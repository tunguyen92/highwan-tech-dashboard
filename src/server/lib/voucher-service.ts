import Decimal from "decimal.js";
import mongoose, { type ClientSession, Types } from "mongoose";

import { maxQuantityDecimalPlacesForUnit, VOUCHER_TYPE, voucherAllowsItem } from "@/lib/wms/constants";
import { BOM_STATUS, Bom } from "@/server/models/bom";
import { Counter } from "@/server/models/counter";
import { Inventory } from "@/server/models/inventory";
import { Item } from "@/server/models/item";
import { type IStockTransaction, StockTransaction } from "@/server/models/stock-transaction";
import { type IVoucher, VOUCHER_RULES, VOUCHER_STATUS, Voucher } from "@/server/models/voucher";

import { explodeBom } from "./bom-explode";
import { D, decimalsOf, isPositive, negate, vnPeriod, vnYear } from "./decimal";
import { applyProductionVoucherChange } from "./production-order-voucher";
import { getStockShortages } from "./stock-availability";

type VoucherMovement = {
  lineNo: number;
  itemId: Types.ObjectId;
  itemCode: string;
  direction: "IN" | "OUT";
  quantity: Types.Decimal128;
};

/**
 * Updates stock and returns the balance after the movement.
 * - IN: adds (upserts the inventory row if missing)
 * - OUT: optionally requires enough stock and updates atomically
 */
async function applyMovement(
  session: ClientSession,
  itemId: Types.ObjectId,
  itemCode: string,
  direction: "IN" | "OUT",
  qty: Types.Decimal128,
  requireAvailableStock: boolean,
): Promise<Types.Decimal128> {
  if (direction === "IN") {
    const inv = await Inventory.findOneAndUpdate(
      { itemId },
      { $inc: { onHand: qty } },
      { upsert: true, returnDocument: "after", session },
    );
    return inv?.onHand ?? D("0");
  }
  const inv = await Inventory.findOneAndUpdate(
    requireAvailableStock ? { itemId, onHand: { $gte: qty } } : { itemId },
    { $inc: { onHand: negate(qty) } },
    { upsert: !requireAvailableStock, returnDocument: "after", session },
  );
  if (!inv && requireAvailableStock) throw new Error(`INSUFFICIENT_STOCK:${itemCode}`);
  return inv?.onHand ?? negate(qty);
}

async function nextVoucherNo(session: ClientSession, prefix: string, date: Date) {
  const year = vnYear(date);
  const c = await Counter.findOneAndUpdate(
    { _id: `${prefix}-${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", session },
  );
  return `${prefix}-${year}-${String(c?.seq).padStart(5, "0")}`;
}

export function productionVoucherNo(date: Date) {
  const iso = date.toISOString();
  return `SX${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
}

async function productionMovements(
  voucher: IVoucher,
  session: ClientSession,
): Promise<{ outputs: VoucherMovement[]; consumptions: VoucherMovement[] }> {
  const outputById = new Map(
    voucher.lines.map((line) => [String(line.itemId), { id: line.itemId, code: line.itemCode }]),
  );
  const boms = await Bom.find({
    outputItemId: { $in: [...outputById.values()].map((item) => item.id) },
    status: BOM_STATUS.ACTIVE,
  })
    .session(session)
    .lean();
  const bomByOutputId = new Map(boms.map((bom) => [String(bom.outputItemId), bom]));
  for (const output of outputById.values()) {
    if (!bomByOutputId.has(String(output.id))) throw new Error(`BOM_NOT_FOUND:${output.code}`);
  }

  const needsByItemId = new Map<string, Decimal>();
  for (const line of voucher.lines) {
    const needs = await explodeBom(line.itemId, line.quantity.toString(), {
      directOnly: true,
      includeIntermediate: true,
      session,
    });
    for (const [itemId, need] of needs) {
      needsByItemId.set(itemId, (needsByItemId.get(itemId) ?? new Decimal(0)).plus(need.norm));
    }
  }

  const componentItems = await Item.find({ _id: { $in: [...needsByItemId.keys()] } }).session(session);
  const componentById = new Map(componentItems.map((item) => [String(item._id), item]));
  for (const [itemId, quantity] of needsByItemId) {
    const item = componentById.get(itemId);
    if (!item) throw new Error(`ITEM_NOT_FOUND:${itemId}`);
    if (!item.isActive) throw new Error(`BOM_ITEM_INACTIVE:${item.code}`);
    const places = maxQuantityDecimalPlacesForUnit(item.unit);
    needsByItemId.set(itemId, quantity.toDecimalPlaces(places, Decimal.ROUND_UP));
  }

  const consumptions = [...needsByItemId]
    .map(([itemId, quantity], index) => {
      const item = componentById.get(itemId);
      if (!item) throw new Error(`ITEM_NOT_FOUND:${itemId}`);
      return {
        lineNo: voucher.lines.length + index + 1,
        itemId: item._id,
        itemCode: item.code,
        direction: "OUT" as const,
        quantity: D(quantity.toString()),
      };
    })
    .sort((a, b) => a.itemCode.localeCompare(b.itemCode));

  const outputs = voucher.lines.map((line) => ({
    lineNo: line.lineNo,
    itemId: line.itemId,
    itemCode: line.itemCode,
    direction: "IN" as const,
    quantity: line.quantity,
  }));

  return { outputs, consumptions };
}

export async function confirmVoucherInTransaction(
  voucherId: string,
  userId: string,
  session: ClientSession,
  confirmedAt = new Date(),
) {
  // Atomically "claim" the voucher: confirming twice still succeeds only once
  const v = await Voucher.findOneAndUpdate(
    { _id: voucherId, status: VOUCHER_STATUS.DRAFT },
    { $set: { status: VOUCHER_STATUS.CONFIRMED, confirmedBy: userId, confirmedAt } },
    { returnDocument: "after", session },
  );
  if (!v) throw new Error("VOUCHER_NOT_DRAFT");
  if (v.lines.length === 0) throw new Error("VOUCHER_EMPTY");
  if (v.type === VOUCHER_TYPE.EXPORT_PROCESSING && !v.productionOrderId) throw new Error("VOUCHER_TYPE_DEPRECATED");
  if (v.type === VOUCHER_TYPE.PRODUCTION_RETURN && !v.productionOrderId) {
    throw new Error("PRODUCTION_VOUCHER_REQUIRES_ORDER");
  }

  const rule = VOUCHER_RULES[v.type];

  // Validate items against their current records
  const items = await Item.find({ _id: { $in: v.lines.map((l) => l.itemId) } }).session(session);
  const byId = new Map(items.map((i) => [String(i._id), i]));
  for (const l of v.lines) {
    const it = byId.get(String(l.itemId));
    if (!it) throw new Error(`ITEM_NOT_FOUND:${l.itemCode}`);
    if (!it.isActive) throw new Error(`ITEM_INACTIVE:${it.code}`);
    if (!voucherAllowsItem(it, v.type)) {
      throw new Error(`ITEM_CAPABILITY_NOT_ALLOWED:${it.code}`);
    }
    if (!isPositive(l.quantity)) throw new Error(`QTY_MUST_BE_POSITIVE:${it.code}`);
    if (decimalsOf(l.quantity) > maxQuantityDecimalPlacesForUnit(it.unit)) {
      throw new Error(`QTY_TOO_MANY_DECIMALS:${it.code}`);
    }
    if (l.remarkQuantity) {
      if (!l.remarkUnit) throw new Error(`REMARK_UNIT_REQUIRED:${it.code}`);
      if (decimalsOf(l.remarkQuantity) > maxQuantityDecimalPlacesForUnit(l.remarkUnit)) {
        throw new Error(`QTY_TOO_MANY_DECIMALS:${it.code}`);
      }
    }
  }

  v.voucherNo =
    v.type === "PRODUCTION_RECEIPT"
      ? productionVoucherNo(confirmedAt)
      : await nextVoucherNo(session, rule.prefix, v.voucherDate);
  const voucherNo = v.voucherNo;
  if (!voucherNo) throw new Error("VOUCHER_NUMBER_MISSING");
  await v.save({ session });

  const movements: VoucherMovement[] =
    v.type === VOUCHER_TYPE.PRODUCTION_RECEIPT && !v.productionOrderId
      ? await productionMovements(v, session).then(({ outputs, consumptions }) => [...consumptions, ...outputs])
      : v.lines.map((line) => ({
          lineNo: line.lineNo,
          itemId: line.itemId,
          itemCode: line.itemCode,
          direction: rule.direction,
          quantity: line.quantity,
        }));
  movements.sort(
    (a, b) =>
      String(a.itemId).localeCompare(String(b.itemId)) ||
      (a.direction === "OUT" ? 0 : 1) - (b.direction === "OUT" ? 0 : 1) ||
      a.lineNo - b.lineNo,
  );
  const shortages = await getStockShortages(
    movements
      .filter((movement) => movement.direction === "OUT")
      .map((movement) => ({ itemId: String(movement.itemId), quantity: new Decimal(movement.quantity.toString()) })),
    session,
  );
  if (shortages.length > 0) {
    const shortage = shortages[0];
    if (shortage) {
      throw new Error(
        `INSUFFICIENT_STOCK:${shortage.itemCode} (${shortage.required} ${shortage.unit} / ${shortage.available} ${shortage.unit})`,
      );
    }
  }

  const txs: Partial<IStockTransaction>[] = [];
  for (const l of movements) {
    const balance = await applyMovement(session, l.itemId, l.itemCode, l.direction, l.quantity, true);
    txs.push({
      kind: "POST",
      voucherId: v._id,
      voucherNo,
      voucherType: v.type,
      lineNo: l.lineNo,
      itemId: l.itemId,
      itemCode: l.itemCode,
      direction: l.direction,
      quantity: l.quantity,
      signedQuantity: l.direction === "IN" ? l.quantity : negate(l.quantity),
      balanceAfter: balance,
      businessDate: v.voucherDate,
      period: v.period,
      createdBy: new Types.ObjectId(userId),
    });
  }
  await StockTransaction.insertMany(txs, { session, ordered: true });
  await applyProductionVoucherChange(v, 1, session);
  return v.toObject();
}

/** Confirms a voucher: posts to the stock ledger in a single transaction */
export async function confirmVoucher(voucherId: string, userId: string) {
  const session = await mongoose.startSession();
  try {
    let result: IVoucher | undefined;
    await session.withTransaction(async () => {
      result = await confirmVoucherInTransaction(voucherId, userId, session);
    });
    if (!result) throw new Error("VOUCHER_CONFIRMATION_FAILED");
    return result;
  } finally {
    await session.endSession();
  }
}

/**
 * Cancels a confirmed voucher: writes REVERSAL transactions, history is never deleted.
 * - Reverses every movement created by the voucher, including BOM component consumption on production receipts.
 * - Negative stock is allowed, including reversals.
 * - Reversals are dated on the CANCELLATION date (already-reported past periods are not altered).
 */
export async function cancelVoucher(voucherId: string, userId: string, reason: string) {
  if (!reason.trim()) throw new Error("CANCEL_REASON_REQUIRED");
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const v = await Voucher.findOneAndUpdate(
        { _id: voucherId, status: VOUCHER_STATUS.CONFIRMED },
        {
          $set: {
            status: VOUCHER_STATUS.CANCELLED,
            cancelledBy: userId,
            cancelledAt: now,
            cancelReason: reason.trim(),
          },
        },
        { returnDocument: "after", session },
      );
      if (!v) throw new Error("VOUCHER_NOT_CONFIRMED");

      const originals = await StockTransaction.find({ voucherId: v._id, kind: "POST" }).session(session);
      if (originals.length === 0) throw new Error("NO_TRANSACTIONS_TO_REVERSE");
      originals.sort((a, b) => String(a.itemId).localeCompare(String(b.itemId)));

      const txs: Partial<IStockTransaction>[] = [];
      for (const o of originals) {
        const dir = o.direction === "IN" ? "OUT" : "IN";
        const balance = await applyMovement(session, o.itemId, o.itemCode, dir, o.quantity, false);
        txs.push({
          kind: "REVERSAL",
          voucherId: v._id,
          voucherNo: o.voucherNo,
          voucherType: o.voucherType,
          lineNo: o.lineNo,
          itemId: o.itemId,
          itemCode: o.itemCode,
          direction: dir,
          quantity: o.quantity,
          signedQuantity: dir === "IN" ? o.quantity : negate(o.quantity),
          balanceAfter: balance,
          businessDate: now,
          period: vnPeriod(now),
          reversalOf: o._id,
          createdBy: new Types.ObjectId(userId),
        });
      }
      await StockTransaction.insertMany(txs, { session, ordered: true });
      await applyProductionVoucherChange(v, -1, session);
    });
  } finally {
    await session.endSession();
  }
}

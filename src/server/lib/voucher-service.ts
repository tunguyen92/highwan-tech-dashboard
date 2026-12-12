import Decimal from "decimal.js";
import mongoose, { type ClientSession, Types } from "mongoose";

import { maxQuantityDecimalPlacesForUnit, VOUCHER_TYPE } from "@/lib/wms/constants";
import { BOM_STATUS, Bom } from "@/server/models/bom";
import { Counter } from "@/server/models/counter";
import { Inventory } from "@/server/models/inventory";
import { Item } from "@/server/models/item";
import { type IStockTransaction, StockTransaction } from "@/server/models/stock-transaction";
import { type IVoucher, VOUCHER_RULES, VOUCHER_STATUS, Voucher } from "@/server/models/voucher";

import { explodeBom } from "./bom-explode";
import { D, decimalsOf, isPositive, negate, vnPeriod, vnYear } from "./decimal";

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
 * - OUT: only subtracts when onHand >= qty (the condition is part of the update itself, so stock cannot go negative even when two vouchers run concurrently)
 */
async function applyMovement(
  session: ClientSession,
  itemId: Types.ObjectId,
  direction: "IN" | "OUT",
  qty: Types.Decimal128,
  errorCode: string,
  itemCode: string,
): Promise<Types.Decimal128> {
  if (direction === "IN") {
    const inv = await Inventory.findOneAndUpdate(
      { itemId },
      { $inc: { onHand: qty } },
      { upsert: true, returnDocument: "after", session },
    );
    return inv?.onHand;
  }
  const inv = await Inventory.findOneAndUpdate(
    { itemId, onHand: { $gte: qty } },
    { $inc: { onHand: negate(qty) } },
    { returnDocument: "after", session },
  );
  if (!inv) throw new Error(`${errorCode}:${itemCode}`);
  return inv.onHand;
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

/** Confirms a voucher: posts to the stock ledger in a single transaction */
export async function confirmVoucher(voucherId: string, userId: string) {
  const session = await mongoose.startSession();
  try {
    let result: IVoucher | undefined;
    await session.withTransaction(async () => {
      // Atomically "claim" the voucher: confirming twice still succeeds only once
      const confirmedAt = new Date();
      const v = await Voucher.findOneAndUpdate(
        { _id: voucherId, status: VOUCHER_STATUS.DRAFT },
        { $set: { status: VOUCHER_STATUS.CONFIRMED, confirmedBy: userId, confirmedAt } },
        { returnDocument: "after", session },
      );
      if (!v) throw new Error("VOUCHER_NOT_DRAFT");
      if (v.lines.length === 0) throw new Error("VOUCHER_EMPTY");
      if (v.type === VOUCHER_TYPE.EXPORT_PROCESSING) throw new Error("VOUCHER_TYPE_DEPRECATED");

      const rule = VOUCHER_RULES[v.type];

      // Validate items against their current records
      const items = await Item.find({ _id: { $in: v.lines.map((l) => l.itemId) } }).session(session);
      const byId = new Map(items.map((i) => [String(i._id), i]));
      for (const l of v.lines) {
        const it = byId.get(String(l.itemId));
        if (!it) throw new Error(`ITEM_NOT_FOUND:${l.itemCode}`);
        if (!it.isActive) throw new Error(`ITEM_INACTIVE:${it.code}`);
        if (!rule.allowed.includes(it.type)) {
          throw new Error(`ITEM_TYPE_NOT_ALLOWED:${it.code}`);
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
        v.type === VOUCHER_TYPE.PRODUCTION_RECEIPT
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

      const txs: Partial<IStockTransaction>[] = [];
      for (const l of movements) {
        const balance = await applyMovement(
          session,
          l.itemId,
          l.direction,
          l.quantity,
          "INSUFFICIENT_STOCK",
          l.itemCode,
        );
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
      result = v.toObject();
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
 * - Fails with INSUFFICIENT_STOCK_FOR_CANCEL when reversing an IN would make stock negative.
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
        const balance = await applyMovement(
          session,
          o.itemId,
          dir,
          o.quantity,
          "INSUFFICIENT_STOCK_FOR_CANCEL",
          o.itemCode,
        );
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
    });
  } finally {
    await session.endSession();
  }
}

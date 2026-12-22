import type { ClientSession } from "mongoose";

import {
  itemHasCapability,
  maxQuantityDecimalPlacesForUnit,
  VOUCHER_TYPE,
  type VoucherIssueReason,
  type VoucherRemarkUnit,
  voucherAllowsItem,
} from "@/lib/wms/constants";
import { BOM_STATUS, Bom } from "@/server/models/bom";
import { Item } from "@/server/models/item";
import { VOUCHER_RULES, VOUCHER_STATUS, Voucher, type VoucherType } from "@/server/models/voucher";

import { D, decimalsOf, isPositive, vnPeriod } from "./decimal";

export type DraftInput = {
  type: VoucherType;
  voucherDate: Date;
  documentNumber?: string;
  issueReason?: VoucherIssueReason;
  batchNote?: string;
  note?: string;
  productionOrderId?: string;
  productionConsumptions?: { itemId: string; quantity: string | number }[];
  lines: {
    itemId: string;
    quantity: string | number;
    remarkQuantity?: string | number;
    remarkText?: string;
    remarkUnit?: VoucherRemarkUnit;
    note?: string;
  }[];
};

/** Builds voucher data, snapshots item info into each line and validates early so users see errors when saving a draft */
async function build(input: DraftInput, session?: ClientSession) {
  const rule = VOUCHER_RULES[input.type];
  if (!rule) throw new Error("VOUCHER_TYPE_INVALID");
  const isProductionIssue = input.type === VOUCHER_TYPE.EXPORT_PROCESSING && Boolean(input.productionOrderId);
  if (input.type === VOUCHER_TYPE.EXPORT_PROCESSING && !isProductionIssue) throw new Error("VOUCHER_TYPE_DEPRECATED");
  if (input.type === VOUCHER_TYPE.PRODUCTION_RETURN && !input.productionOrderId) {
    throw new Error("PRODUCTION_VOUCHER_REQUIRES_ORDER");
  }
  if (
    input.productionOrderId &&
    input.type !== VOUCHER_TYPE.EXPORT_PROCESSING &&
    input.type !== VOUCHER_TYPE.PRODUCTION_RETURN &&
    input.type !== VOUCHER_TYPE.PRODUCTION_RECEIPT
  ) {
    throw new Error("PRODUCTION_VOUCHER_TYPE_INVALID");
  }

  const ids = input.lines.map((l) => l.itemId);
  if (new Set(ids).size !== ids.length) throw new Error("VOUCHER_DUPLICATE_ITEM");

  const consumptionIds = input.productionConsumptions?.map((line) => line.itemId) ?? [];
  const items = await Item.find({ _id: { $in: [...ids, ...consumptionIds] } })
    .session(session ?? null)
    .lean();
  const byId = new Map(items.map((i) => [String(i._id), i]));

  const lines = input.lines.map((l, idx) => {
    const it = byId.get(String(l.itemId));
    if (!it) throw new Error(`ITEM_NOT_FOUND:${l.itemId}`);
    if (!it.isActive) throw new Error(`ITEM_INACTIVE:${it.code}`);
    if (!voucherAllowsItem(it, input.type)) {
      throw new Error(`ITEM_CAPABILITY_NOT_ALLOWED:${it.code}`);
    }
    const qty = D(l.quantity);
    if (!isPositive(qty)) throw new Error(`QTY_MUST_BE_POSITIVE:${it.code}`);
    if (decimalsOf(qty) > maxQuantityDecimalPlacesForUnit(it.unit)) {
      throw new Error(`QTY_TOO_MANY_DECIMALS:${it.code}`);
    }
    const remarkQuantity = l.remarkQuantity !== undefined ? D(l.remarkQuantity) : undefined;
    if (remarkQuantity && !isPositive(remarkQuantity)) throw new Error(`REMARK_QTY_MUST_BE_POSITIVE:${it.code}`);
    if (remarkQuantity && !l.remarkUnit) throw new Error(`REMARK_UNIT_REQUIRED:${it.code}`);
    if (remarkQuantity && decimalsOf(remarkQuantity) > maxQuantityDecimalPlacesForUnit(l.remarkUnit ?? "")) {
      throw new Error(`QTY_TOO_MANY_DECIMALS:${it.code}`);
    }
    return {
      lineNo: idx + 1,
      itemId: it._id,
      itemCode: it.code,
      itemName: it.name,
      unit: it.unit,
      quantity: qty,
      remarkQuantity,
      remarkText: l.remarkText,
      remarkUnit: l.remarkUnit,
      note: l.note,
    };
  });
  if (input.type === "PRODUCTION_RECEIPT" && !input.productionOrderId) {
    const outputIds = lines.map((line) => line.itemId);
    const activeBoms = await Bom.find({
      outputItemId: { $in: outputIds },
      status: BOM_STATUS.ACTIVE,
    })
      .select("outputItemId")
      .lean();
    const activeOutputIds = new Set(activeBoms.map((bom) => String(bom.outputItemId)));
    for (const line of lines) {
      if (!activeOutputIds.has(String(line.itemId))) throw new Error(`BOM_NOT_FOUND:${line.itemCode}`);
    }
  }

  const productionConsumptions = input.productionConsumptions?.map((line) => {
    const item = byId.get(String(line.itemId));
    if (!item) throw new Error(`ITEM_NOT_FOUND:${line.itemId}`);
    if (!item.isActive) throw new Error(`ITEM_INACTIVE:${item.code}`);
    if (!itemHasCapability(item, "consume")) throw new Error(`ITEM_NOT_CONSUMABLE:${item.code}`);
    const quantity = D(line.quantity);
    if (!isPositive(quantity)) throw new Error(`QTY_MUST_BE_POSITIVE:${item.code}`);
    if (decimalsOf(quantity) > maxQuantityDecimalPlacesForUnit(item.unit)) {
      throw new Error(`QTY_TOO_MANY_DECIMALS:${item.code}`);
    }
    return {
      itemId: item._id,
      itemCode: item.code,
      quantity,
    };
  });

  return {
    type: input.type,
    direction: rule.direction,
    voucherDate: input.voucherDate,
    documentNumber: input.type === "PRODUCTION_RECEIPT" ? undefined : input.documentNumber,
    issueReason: rule.direction === "OUT" ? input.issueReason : undefined,
    period: vnPeriod(input.voucherDate),
    batchNote: input.batchNote,
    note: input.note,
    productionOrderId: input.productionOrderId,
    productionConsumptions,
    lines,
  };
}

export async function createDraftVoucher(input: DraftInput, userId: string, session?: ClientSession) {
  const data = await build(input, session);
  if (session) {
    const [voucher] = await Voucher.create([{ ...data, status: VOUCHER_STATUS.DRAFT, createdBy: userId }], { session });
    if (!voucher) throw new Error("VOUCHER_CREATION_FAILED");
    return voucher;
  }
  return Voucher.create({ ...data, status: VOUCHER_STATUS.DRAFT, createdBy: userId });
}

/** Only editable while DRAFT (the condition is part of the update itself, so a voucher that was just confirmed is never overwritten) */
export async function updateDraftVoucher(voucherId: string, input: DraftInput) {
  const data = await build(input);
  const unset: Record<string, string> = {
    productionRef: "",
    productionOrderId: "",
    productionConsumptions: "",
  };
  if (!data.documentNumber) unset.documentNumber = "";
  if (!data.issueReason) unset.issueReason = "";
  if (!data.batchNote) unset.batchNote = "";
  if (!data.note) unset.note = "";
  const res = await Voucher.updateOne(
    { _id: voucherId, status: VOUCHER_STATUS.DRAFT },
    { $set: data, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
  );
  if (res.matchedCount === 0) throw new Error("VOUCHER_NOT_EDITABLE");
}

export async function deleteDraftVoucher(voucherId: string) {
  const res = await Voucher.deleteOne({ _id: voucherId, status: VOUCHER_STATUS.DRAFT });
  if (res.deletedCount === 0) throw new Error("VOUCHER_NOT_EDITABLE");
}

export async function createFollowupDraftVoucher(sourceVoucherId: string, userId: string) {
  const source = await Voucher.findById(sourceVoucherId).lean();
  if (!source || source.status !== VOUCHER_STATUS.CONFIRMED) throw new Error("VOUCHER_NOT_CONFIRMED");

  const targetType: VoucherType | null = source.type === "PRODUCTION_RECEIPT" ? "EXPORT_PRODUCT" : null;
  if (!targetType) throw new Error("VOUCHER_FOLLOW_UP_INVALID");

  const sourceItems = await Item.find({ _id: { $in: source.lines.map((line) => line.itemId) } }).lean();
  const itemById = new Map(sourceItems.map((item) => [String(item._id), item]));
  const lines = source.lines.flatMap((line) => {
    const item = itemById.get(String(line.itemId));
    return item && voucherAllowsItem(item, targetType)
      ? [{ itemId: String(line.itemId), quantity: line.quantity.toString() }]
      : [];
  });
  if (lines.length === 0) throw new Error("VOUCHER_FOLLOW_UP_NO_ITEMS");

  return createDraftVoucher(
    {
      type: targetType,
      voucherDate: new Date(),
      batchNote: source.batchNote ?? source.voucherNo ?? undefined,
      lines,
    },
    userId,
  );
}

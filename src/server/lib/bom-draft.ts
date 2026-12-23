import { Types } from "mongoose";

import { DEFAULT_BOM_SCRAP_PERCENT, itemHasCapability } from "@/lib/wms/constants";
import { BOM_STATUS, Bom } from "@/server/models/bom";
import { Item } from "@/server/models/item";

import { D, isPositive } from "./decimal";

type ComponentInput = { itemId: string; quantity: string | number; scrapPercent?: number; note?: string };

/** Snapshots item info into BOM components and validates them early (cycle check happens on activation) */
async function buildComponents(outputItemId: string, components: ComponentInput[]) {
  const out = await Item.findById(outputItemId).lean();
  if (!out) throw new Error("ITEM_NOT_FOUND");
  if (!itemHasCapability(out, "manufacture")) throw new Error("BOM_OUTPUT_MUST_BE_MANUFACTURABLE");

  const ids = components.map((l) => l.itemId);
  if (new Set(ids).size !== ids.length) throw new Error("BOM_DUPLICATE_LINE");
  if (ids.includes(String(outputItemId))) throw new Error("BOM_SELF_REFERENCE");

  const items = await Item.find({ _id: { $in: ids } }).lean();
  const byId = new Map(items.map((i) => [String(i._id), i]));

  const built = components.map((l) => {
    const it = byId.get(String(l.itemId));
    if (!it) throw new Error("BOM_LINE_ITEM_NOT_FOUND");
    if (!it.isActive) throw new Error(`BOM_ITEM_INACTIVE:${it.code}`);
    if (!itemHasCapability(it, "consume")) throw new Error(`BOM_ITEM_NOT_CONSUMABLE:${it.code}`);
    const q = D(l.quantity);
    if (!isPositive(q)) throw new Error(`BOM_QTY_MUST_BE_POSITIVE:${it.code}`);
    return {
      itemId: it._id,
      itemCode: it.code,
      itemName: it.name,
      unit: it.unit,
      quantity: q,
      scrapPercent: l.scrapPercent ?? DEFAULT_BOM_SCRAP_PERCENT,
      note: l.note,
    };
  });
  return { out, built };
}

export async function createBomDraft(
  outputItemId: string,
  components: ComponentInput[],
  note: string | undefined,
  userId: string,
) {
  const { out, built } = await buildComponents(outputItemId, components);
  if (await Bom.exists({ outputItemId, status: BOM_STATUS.DRAFT })) throw new Error("BOM_DRAFT_EXISTS");

  const last = await Bom.findOne({ outputItemId }).sort({ version: -1 }).select("version").lean();
  return Bom.create({
    outputItemId: out._id,
    outputItemCode: out.code,
    version: (last?.version ?? 0) + 1, // unique index (outputItemId, version) guards against races
    status: BOM_STATUS.DRAFT,
    components: built,
    note,
    createdBy: userId,
  });
}

/** Only DRAFT BOMs can change; the status condition is part of the update itself */
export async function updateBomDraft(bomId: string, components: ComponentInput[], note?: string) {
  const bom = await Bom.findById(bomId).select("outputItemId").lean();
  if (!bom) throw new Error("BOM_NOT_FOUND");
  const { built } = await buildComponents(String(bom.outputItemId), components);

  const res = await Bom.updateOne({ _id: bomId, status: BOM_STATUS.DRAFT }, { $set: { components: built, note } });
  if (res.matchedCount === 0) throw new Error("BOM_NOT_EDITABLE");
}

export async function deleteBomDraft(bomId: string) {
  const res = await Bom.deleteOne({ _id: bomId, status: BOM_STATUS.DRAFT });
  if (res.deletedCount === 0) throw new Error("BOM_NOT_EDITABLE");
}

/** Starts a new version from an existing one (typically the ACTIVE BOM) */
export async function cloneBomAsDraft(bomId: string, userId: string) {
  const src = await Bom.findById(bomId).lean();
  if (!src) throw new Error("BOM_NOT_FOUND");
  if (await Bom.exists({ outputItemId: src.outputItemId, status: BOM_STATUS.DRAFT })) {
    throw new Error("BOM_DRAFT_EXISTS");
  }

  const last = await Bom.findOne({ outputItemId: src.outputItemId }).sort({ version: -1 }).select("version").lean();
  return Bom.create({
    outputItemId: src.outputItemId,
    outputItemCode: src.outputItemCode,
    version: (last?.version ?? 0) + 1,
    status: BOM_STATUS.DRAFT,
    components: src.components.map((line) => ({
      itemId: line.itemId,
      itemCode: line.itemCode,
      itemName: line.itemName,
      unit: line.unit,
      quantity: line.quantity,
      scrapPercent: line.scrapPercent,
      note: line.note,
    })),
    note: src.note,
    createdBy: userId,
  });
}

/** Which ACTIVE BOMs use this item */
export async function getWhereUsed(itemId: string) {
  return Bom.find(
    { "components.itemId": new Types.ObjectId(itemId), status: BOM_STATUS.ACTIVE },
    {
      outputItemId: 1,
      outputItemCode: 1,
      version: 1,
      components: { $elemMatch: { itemId: new Types.ObjectId(itemId) } },
    },
  ).lean();
}

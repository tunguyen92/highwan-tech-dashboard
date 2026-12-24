import mongoose, { type ClientSession, Types } from "mongoose";

import { BOM_STATUS, type BomStatus, DEFAULT_BOM_SCRAP_PERCENT, itemHasCapability } from "@/lib/wms/constants";
import type { BomDTO } from "@/lib/wms/types";
import { Bom } from "@/server/models/bom";
import { Item } from "@/server/models/item";

import { isPositive } from "./decimal";

type BomPageFilter = {
  outputItemId?: string;
  status?: BomStatus;
  q?: string;
  page: number;
  pageSize: number;
};

const escapeRegex = (value: string) => value.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");

export async function getBomDetail(bomId: string): Promise<BomDTO | null> {
  const bom = await Bom.findById(bomId).lean();
  if (!bom) return null;

  const itemIds = [bom.outputItemId, ...bom.components.map((component) => component.itemId)];
  const items = await Item.find({ _id: { $in: itemIds } }, "name spec unit").lean();
  const itemById = new Map(items.map((item) => [String(item._id), item]));
  const outputItem = itemById.get(String(bom.outputItemId));

  return {
    _id: String(bom._id),
    outputItemId: String(bom.outputItemId),
    outputItemCode: bom.outputItemCode,
    outputItemName: outputItem?.name,
    outputItemSpec: outputItem?.spec,
    outputItemUnit: outputItem?.unit,
    version: bom.version,
    status: bom.status,
    effectiveFrom: bom.effectiveFrom?.toISOString(),
    components: bom.components.map((component) => ({
      itemId: String(component.itemId),
      itemCode: component.itemCode,
      itemName: component.itemName,
      scrapPercent: component.scrapPercent ?? DEFAULT_BOM_SCRAP_PERCENT,
      itemSpec: itemById.get(String(component.itemId))?.spec,
      unit: component.unit,
      quantity: component.quantity.toString(),
      note: component.note,
    })),
    note: bom.note,
    updatedAt: bom.updatedAt.toISOString(),
  };
}

export async function listBomsPage(f: BomPageFilter) {
  const match: Record<string, unknown> = {};
  if (f.outputItemId) match.outputItemId = new Types.ObjectId(f.outputItemId);
  if (f.status) match.status = f.status;
  if (f.q) {
    const search = new RegExp(escapeRegex(f.q), "i");
    const outputItemIds = await Item.find(
      { $or: [{ code: search }, { name: search }, { spec: search }] },
      { _id: 1 },
    ).lean();
    match.$or = [{ outputItemCode: search }, { outputItemId: { $in: outputItemIds.map((item) => item._id) } }];
  }

  const [rows, total] = await Promise.all([
    Bom.aggregate([
      { $match: match },
      { $sort: { outputItemCode: 1, version: -1, _id: 1 } },
      { $skip: (f.page - 1) * f.pageSize },
      { $limit: f.pageSize },
      {
        $lookup: {
          from: Item.collection.name,
          localField: "outputItemId",
          foreignField: "_id",
          as: "outputItem",
        },
      },
      { $unwind: { path: "$outputItem", preserveNullAndEmptyArrays: true } },
      {
        $addFields: {
          lineCount: { $size: "$components" },
          outputItemName: { $ifNull: ["$outputItem.name", ""] },
          outputItemSpec: { $ifNull: ["$outputItem.spec", ""] },
        },
      },
      { $project: { components: 0, outputItem: 0 } },
    ]),
    Bom.countDocuments(match),
  ]);

  return { rows, total, page: f.page, pageSize: f.pageSize };
}

/**
 * Prevents circular references: walks down the ACTIVE BOMs of non-material items.
 * Reaching outputItemId again means there is a cycle.
 */
export async function assertNoCycle(
  outputItemId: Types.ObjectId | string,
  componentItemIds: (Types.ObjectId | string)[],
  session?: ClientSession,
) {
  const target = String(outputItemId);
  const visited = new Set<string>();
  const stack = componentItemIds.map(String);

  while (stack.length) {
    const id = stack.pop();
    if (id === undefined) break;
    if (id === target) throw new Error("BOM_CIRCULAR_REFERENCE");
    if (visited.has(id)) continue;
    visited.add(id);

    const child = (await Bom.findOne({ outputItemId: id, status: BOM_STATUS.ACTIVE }, { "components.itemId": 1 })
      .session(session ?? null)
      .lean()) as { components: { itemId: Types.ObjectId }[] } | null;
    if (child) stack.push(...child.components.map((l) => String(l.itemId)));
  }
}

/** Validates item capabilities used in a BOM */
async function assertItemCapabilities(bom: InstanceType<typeof Bom>, session: ClientSession) {
  const out = await Item.findById(bom.outputItemId).session(session);
  if (!out || !itemHasCapability(out, "manufacture")) throw new Error("BOM_OUTPUT_MUST_BE_MANUFACTURABLE");

  const items = await Item.find({ _id: { $in: bom.components.map((l) => l.itemId) } }).session(session);
  if (items.length !== bom.components.length) throw new Error("BOM_LINE_ITEM_NOT_FOUND");
  const itemById = new Map(items.map((item) => [String(item._id), item]));
  for (const line of bom.components) {
    const it = itemById.get(String(line.itemId));
    if (!it) throw new Error("BOM_LINE_ITEM_NOT_FOUND");
    if (!it.isActive) throw new Error(`BOM_ITEM_INACTIVE:${it.code}`);
    if (!itemHasCapability(it, "consume")) throw new Error(`BOM_ITEM_NOT_CONSUMABLE:${it.code}`);
    if (!isPositive(line.quantity)) throw new Error(`BOM_QTY_MUST_BE_POSITIVE:${it.code}`);
  }
}

/** Activates a BOM: archives the current ACTIVE version and activates the new one in a single transaction */
export async function activateBom(bomId: string, userId: string) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const bom = await Bom.findById(bomId).session(session);
      if (!bom) throw new Error("BOM_NOT_FOUND");
      if (bom.status !== BOM_STATUS.DRAFT) throw new Error("BOM_ONLY_DRAFT_CAN_BE_ACTIVATED");

      await assertItemCapabilities(bom, session);
      await assertNoCycle(
        bom.outputItemId,
        bom.components.map((l) => l.itemId),
        session,
      );

      await Bom.updateMany(
        { outputItemId: bom.outputItemId, status: BOM_STATUS.ACTIVE },
        { $set: { status: BOM_STATUS.ARCHIVED } },
        { session },
      );
      bom.status = BOM_STATUS.ACTIVE;
      bom.activatedBy = new Types.ObjectId(userId);
      bom.activatedAt = new Date();
      bom.effectiveFrom ??= new Date();
      await bom.save({ session });
    });
  } finally {
    await session.endSession();
  }
}

"use server";

import { Types } from "mongoose";
import { z } from "zod";

import { DEFAULT_BOM_SCRAP_PERCENT } from "@/lib/wms/constants";
import { run } from "@/server/lib/action";
import { cloneBomAsDraft, createBomDraft, deleteBomDraft, getWhereUsed, updateBomDraft } from "@/server/lib/bom-draft";
import { calculateBomRequirements, getBomTree } from "@/server/lib/bom-explode";
import { activateBom, listBomsPage } from "@/server/lib/bom-service";
import { bomComponentsSchema, bomFilterSchema, bomPageFilterSchema, objectId, qty } from "@/server/lib/schemas";
import { Bom } from "@/server/models/bom";
import { Item } from "@/server/models/item";

export async function listBomsPageAction(input: unknown = {}) {
  return run("bom:read", async () => listBomsPage(bomPageFilterSchema.parse(input)));
}

export async function listBomsAction(input: unknown = {}) {
  return run("bom:read", async () => {
    const f = bomFilterSchema.parse(input);
    const match: Record<string, unknown> = {};
    if (f.outputItemId) match.outputItemId = new Types.ObjectId(f.outputItemId);
    if (f.status) match.status = f.status;
    return Bom.aggregate([
      { $match: match },
      { $sort: { outputItemId: 1, version: -1 } },
      { $limit: 500 },
      { $addFields: { lineCount: { $size: "$components" } } },
      { $project: { components: 0 } },
    ]);
  });
}

export async function getBomAction(bomId: unknown) {
  return run("bom:read", async () => {
    const bom = await Bom.findById(objectId.parse(bomId)).lean();
    if (!bom) return null;
    const items = await Item.find({ _id: { $in: bom.components.map((component) => component.itemId) } }, "spec").lean();
    const specById = new Map(items.map((item) => [String(item._id), item.spec]));
    return {
      ...bom,
      components: bom.components.map((component) => ({
        ...component,
        scrapPercent: component.scrapPercent ?? DEFAULT_BOM_SCRAP_PERCENT,
        itemSpec: specById.get(String(component.itemId)),
      })),
    };
  });
}

export async function createBomDraftAction(outputItemId: unknown, components: unknown, note?: unknown) {
  return run("bom:write", async (user) => {
    const bom = await createBomDraft(
      objectId.parse(outputItemId),
      bomComponentsSchema.parse(components),
      z.string().max(500).optional().parse(note),
      user.id,
    );
    return { id: String(bom._id) };
  });
}

export async function updateBomDraftAction(bomId: unknown, components: unknown, note?: unknown) {
  return run("bom:write", async () => {
    await updateBomDraft(
      objectId.parse(bomId),
      bomComponentsSchema.parse(components),
      z.string().max(500).optional().parse(note),
    );
    return true;
  });
}

export async function deleteBomDraftAction(bomId: unknown) {
  return run("bom:write", async () => {
    await deleteBomDraft(objectId.parse(bomId));
    return true;
  });
}

/** Starts a new version from an existing BOM; ACTIVE BOMs are never edited in place */
export async function cloneBomAction(bomId: unknown) {
  return run("bom:write", async (user) => {
    const bom = await cloneBomAsDraft(objectId.parse(bomId), user.id);
    return { id: String(bom._id) };
  });
}

export async function activateBomAction(bomId: unknown) {
  return run("bom:activate", async (user) => {
    await activateBom(objectId.parse(bomId), user.id);
    return true;
  });
}

export async function whereUsedAction(itemId: unknown) {
  return run("bom:read", async () => getWhereUsed(objectId.parse(itemId)));
}

/** Preview of the fully exploded requirement (down to raw materials) for N finished products */
export async function explodePreviewAction(productId: unknown, quantity: unknown) {
  return run("bom:read", async () => calculateBomRequirements(objectId.parse(productId), qty.parse(quantity)));
}

/** Multi-level tree of a BOM for the detail screen */
export async function bomTreeAction(bomId: unknown) {
  return run("bom:read", async () => getBomTree(objectId.parse(bomId)));
}

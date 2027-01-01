import type { Types } from "mongoose";
import type { z } from "zod";

import {
  DEFAULT_ITEM_CAPABILITIES,
  type ItemCapabilities,
  type ItemCapability,
  type ItemCategory,
  itemCapabilities,
  maxQuantityDecimalPlacesForUnit,
  productionLineValues,
} from "@/lib/wms/constants";
import { Bom } from "@/server/models/bom";
import { Inventory } from "@/server/models/inventory";
import { Item } from "@/server/models/item";
import { ItemPriceVersion } from "@/server/models/item-price-version";
import { ProductionOrder } from "@/server/models/production-order";
import { StockTransaction } from "@/server/models/stock-transaction";
import { Voucher } from "@/server/models/voucher";

import { D, decimalsOf } from "./decimal";
import type { itemCreateSchema } from "./schemas";

// Changing any of these after the item has been used would corrupt history or snapshots
const LOCKED_WHEN_REFERENCED = ["code", "category", "unit"] as const;

const escapeRegex = (s: string) => s.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
const normalizeItem = <
  T extends {
    category: ItemCategory;
    capabilities?: Partial<ItemCapabilities>;
    isStocked: boolean;
  },
>(
  item: T,
) => ({
  ...item,
  isStocked: true,
  capabilities: itemCapabilities(item),
});

export const withItemCapabilities = normalizeItem;

/** True when the item appears in any voucher, ledger entry or BOM */
export async function isItemReferenced(itemId: string | Types.ObjectId) {
  const [tx, voucher, bom, productionOrder] = await Promise.all([
    StockTransaction.exists({ itemId }),
    Voucher.exists({
      $or: [
        { "lines.itemId": itemId },
        { "productionConsumptions.itemId": itemId },
        { "productionRef.productId": itemId },
      ],
    }),
    Bom.exists({
      $or: [{ outputItemId: itemId }, { "components.itemId": itemId }],
    }),
    ProductionOrder.exists({
      $or: [{ productId: itemId }, { "materials.itemId": itemId }],
    }),
  ]);
  return Boolean(tx ?? voucher ?? bom ?? productionOrder);
}

type ItemListFilter = {
  category?: ItemCategory;
  categories?: ItemCategory[];
  capability?: ItemCapability;
  productionLine?: string;
  q?: string;
  includeInactive: boolean;
  inactiveOnly: boolean;
};

function buildItemFilter(f: ItemListFilter) {
  const filter: any = {};
  if (f.category) filter.category = f.category;
  else if (f.categories) filter.category = { $in: f.categories };
  if (f.capability) {
    filter.$and = [...(filter.$and ?? []), itemCapabilityQuery(f.capability)];
  }
  if (f.productionLine) filter.productionLine = { $in: productionLineValues(f.productionLine) };
  if (f.inactiveOnly) filter.isActive = false;
  else if (!f.includeInactive) filter.isActive = true;
  if (f.q) {
    const re = new RegExp(escapeRegex(f.q), "i");
    filter.$or = [{ code: re }, { name: re }, { spec: re }];
  }
  return filter;
}

export function itemCapabilityQuery(capability: ItemCapability) {
  const allowedCategories = (Object.keys(DEFAULT_ITEM_CAPABILITIES) as ItemCategory[]).filter(
    (category) => capability !== "sell" || category !== "MATERIAL",
  );
  const legacyCategories = allowedCategories.filter((category) => DEFAULT_ITEM_CAPABILITIES[category][capability]);
  return {
    $or: [
      { [`capabilities.${capability}`]: true, category: { $in: allowedCategories } },
      { [`capabilities.${capability}`]: { $exists: false }, category: { $in: legacyCategories } },
    ],
  };
}

export async function listItems(f: ItemListFilter) {
  const filter = buildItemFilter(f);
  const items = await Item.find(filter).select("-price").sort({ code: 1 }).limit(1000).lean();
  return items.map(normalizeItem);
}

export async function listItemsPage(f: ItemListFilter & { page: number; pageSize: number; excludeIds?: string[] }) {
  const filter = buildItemFilter(f);
  if (f.excludeIds?.length) filter._id = { $nin: f.excludeIds };
  const [rows, total] = await Promise.all([
    Item.find(filter)
      .select("-price")
      .sort({ code: 1, _id: 1 })
      .skip((f.page - 1) * f.pageSize)
      .limit(f.pageSize)
      .lean(),
    Item.countDocuments(filter),
  ]);
  return {
    rows: rows.map(normalizeItem),
    total,
    page: f.page,
    pageSize: f.pageSize,
  };
}

export async function createItem(input: Omit<z.infer<typeof itemCreateSchema>, "price">) {
  if (input.category === "MATERIAL" && input.capabilities?.sell) throw new Error("MATERIAL_NOT_SELLABLE");
  const minStock = D(input.minStock ?? "0");
  if (decimalsOf(minStock) > maxQuantityDecimalPlacesForUnit(input.unit)) {
    throw new Error("QTY_TOO_MANY_DECIMALS");
  }
  return Item.create({
    ...input,
    capabilities: itemCapabilities(input),
    minStock,
  });
}

export async function updateItem(itemId: string, patch: Record<string, any>) {
  const item = await Item.findById(itemId);
  if (!item) throw new Error("ITEM_NOT_FOUND");
  const nextCategory = patch.category ?? item.category;
  if (nextCategory === "MATERIAL" && patch.capabilities?.sell) throw new Error("MATERIAL_NOT_SELLABLE");

  const unit = patch.unit ?? item.unit;
  const minStock = patch.minStock === undefined ? item.minStock : D(patch.minStock);
  if (decimalsOf(minStock) > maxQuantityDecimalPlacesForUnit(unit)) {
    throw new Error("QTY_TOO_MANY_DECIMALS");
  }

  const changesLocked = LOCKED_WHEN_REFERENCED.some(
    (k) => patch[k] !== undefined && String(patch[k]).toUpperCase() !== String(item.get(k)).toUpperCase(),
  );
  if (changesLocked && (await isItemReferenced(item._id))) throw new Error("ITEM_FIELD_LOCKED");

  if (patch.minStock !== undefined) patch.minStock = D(patch.minStock);
  if (patch.category !== undefined && patch.capabilities === undefined) {
    patch.capabilities = itemCapabilities({ category: patch.category as ItemCategory });
  }
  item.set(patch);
  await item.save();
  return normalizeItem(item.toObject());
}

export async function setItemActive(itemId: string, isActive: boolean) {
  if (!isActive) {
    const inv = await Inventory.findOne({ itemId }).lean();
    if (inv && parseFloat(inv.onHand.toString()) > 0) throw new Error("ITEM_HAS_STOCK");
  }
  const res = await Item.updateOne({ _id: itemId }, { $set: { isActive } });
  if (res.matchedCount === 0) throw new Error("ITEM_NOT_FOUND");
}

export async function deleteItem(itemId: string) {
  const item = await Item.exists({ _id: itemId });
  if (!item) throw new Error("ITEM_NOT_FOUND");

  const bom = await Bom.exists({
    $or: [{ outputItemId: itemId }, { "components.itemId": itemId }],
  });
  if (bom) throw new Error("ITEM_HAS_BOM");

  const referenced = await isItemReferenced(itemId);
  if (referenced) throw new Error("ITEM_IN_USE");

  const inventory = await Inventory.findOne({ itemId }).lean();
  if (inventory && Number(inventory.onHand.toString()) !== 0) throw new Error("ITEM_HAS_STOCK");

  await Inventory.deleteMany({ itemId });
  await ItemPriceVersion.deleteMany({ itemId });
  const result = await Item.deleteOne({ _id: itemId });
  if (result.deletedCount === 0) throw new Error("ITEM_NOT_FOUND");
}

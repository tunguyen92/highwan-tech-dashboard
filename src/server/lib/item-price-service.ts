import { Types } from "mongoose";

import { ITEM_PRICE_CATEGORIES, itemHasManagedPrice } from "@/lib/wms/constants";
import { toYmd, ymdToDate } from "@/lib/wms/format";
import { Item } from "@/server/models/item";
import { ItemPriceVersion } from "@/server/models/item-price-version";

import { D } from "./decimal";

function escapeRegex(value: string) {
  return value.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
}

export async function withCurrentItemPrices<T extends { _id: Types.ObjectId }>(items: T[]) {
  const versions = await ItemPriceVersion.find({
    itemId: { $in: items.map((item) => item._id) },
    effectiveFrom: { $lte: new Date() },
  })
    .sort({ itemId: 1, effectiveFrom: -1, _id: -1 })
    .select("itemId price")
    .lean();
  const prices = new Map<string, Types.Decimal128>();
  for (const version of versions) {
    const key = String(version.itemId);
    if (!prices.has(key)) prices.set(key, version.price);
  }
  return items.map((item) => ({ ...item, price: prices.get(String(item._id)) }));
}

export async function createInitialItemPrice(itemId: string, price: string, effectiveFrom: Date, createdBy: string) {
  return ItemPriceVersion.create({
    itemId,
    price: D(price),
    effectiveFrom: ymdToDate(toYmd(effectiveFrom)),
    note: "Giá ban đầu.",
    createdBy,
  });
}

export async function createItemPriceVersion(
  itemId: string,
  input: { price: string; effectiveFrom: Date; note?: string },
  createdBy: string,
  options: { replaceSameDay?: boolean; allowUnmanaged?: boolean } = {},
) {
  const item = await Item.findById(itemId).select("category capabilities isActive").lean();
  if (!item) throw new Error("ITEM_NOT_FOUND");
  if (!item.isActive) throw new Error("ITEM_INACTIVE");
  if (!options.allowUnmanaged && !itemHasManagedPrice(item)) throw new Error("ITEM_PRICE_CATEGORY_INVALID");

  const data = {
    price: D(input.price),
    effectiveFrom: input.effectiveFrom,
    note: input.note,
    createdBy: new Types.ObjectId(createdBy),
  };
  const existing = await ItemPriceVersion.exists({ itemId, effectiveFrom: input.effectiveFrom });
  if (existing && !options.replaceSameDay) throw new Error("PRICE_VERSION_EXISTS");

  const version = existing
    ? await ItemPriceVersion.findOneAndUpdate(
        { itemId, effectiveFrom: input.effectiveFrom },
        { $set: data },
        { returnDocument: "after" },
      )
    : await ItemPriceVersion.create({ itemId, ...data });
  if (!version) throw new Error("PRICE_VERSION_NOT_FOUND");

  return version;
}

export async function listItemPriceVersions(filter: { q?: string; itemId?: string; page: number; pageSize: number }) {
  const itemFilter: Record<string, unknown> = {
    category: { $in: ITEM_PRICE_CATEGORIES },
    isActive: true,
  };
  if (filter.itemId) itemFilter._id = filter.itemId;
  if (filter.q) {
    const pattern = new RegExp(escapeRegex(filter.q), "i");
    itemFilter.$and = [{ $or: [{ code: pattern }, { name: pattern }, { spec: pattern }] }];
  }

  const items = await Item.find(itemFilter).select("_id code name spec").lean();
  const itemById = new Map(items.map((item) => [String(item._id), item]));
  const itemIds = items.map((item) => item._id);
  const query = { itemId: { $in: itemIds } };
  const [versions, total] = await Promise.all([
    ItemPriceVersion.find(query)
      .sort({ effectiveFrom: -1, itemId: 1, _id: -1 })
      .skip((filter.page - 1) * filter.pageSize)
      .limit(filter.pageSize)
      .lean(),
    ItemPriceVersion.countDocuments(query),
  ]);

  return {
    rows: versions.flatMap((version) => {
      const item = itemById.get(String(version.itemId));
      if (!item) return [];
      return [
        {
          _id: String(version._id),
          itemId: String(item._id),
          itemCode: item.code,
          itemName: item.name,
          itemSpec: item.spec,
          price: version.price,
          effectiveFrom: version.effectiveFrom,
          note: version.note,
          createdAt: version.createdAt,
        },
      ];
    }),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export async function getItemPricesForReport(items: { _id: Types.ObjectId }[], through: Date) {
  const versions = await ItemPriceVersion.find({
    itemId: { $in: items.map((item) => item._id) },
    effectiveFrom: { $lte: through },
  })
    .sort({ itemId: 1, effectiveFrom: 1, _id: 1 })
    .lean();
  const byItem = new Map<string, { effectiveFrom: Date; price: string }[]>();
  for (const version of versions) {
    const key = String(version.itemId);
    const list = byItem.get(key) ?? [];
    list.push({ effectiveFrom: version.effectiveFrom, price: version.price.toString() });
    byItem.set(key, list);
  }
  return byItem;
}

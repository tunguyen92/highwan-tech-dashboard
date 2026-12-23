import { Types } from "mongoose";

import { ITEM_PRICE_CATEGORIES, itemHasManagedPrice } from "@/lib/wms/constants";
import { toYmd, ymdToDate } from "@/lib/wms/format";
import { Item } from "@/server/models/item";
import { ItemPriceVersion } from "@/server/models/item-price-version";

import { D } from "./decimal";

function escapeRegex(value: string) {
  return value.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
}

async function syncCurrentItemPrice(itemId: string) {
  const current = await ItemPriceVersion.findOne({ itemId, effectiveFrom: { $lte: new Date() } })
    .sort({ effectiveFrom: -1, _id: -1 })
    .select("price")
    .lean();
  if (current) await Item.updateOne({ _id: itemId }, { $set: { price: current.price } });
}

async function seedLegacyPrice(
  itemId: string,
  price: Types.Decimal128 | undefined,
  createdAt: Date,
  createdBy: string,
) {
  if (price === undefined || (await ItemPriceVersion.exists({ itemId }))) return;
  await ItemPriceVersion.create({
    itemId,
    price,
    effectiveFrom: ymdToDate(toYmd(createdAt)),
    note: "Giá hiện có trước khi bật quản lý lịch sử giá.",
    createdBy,
  });
}

export async function backfillLegacyItemPrices(
  items: { _id: Types.ObjectId; price?: Types.Decimal128; createdAt: Date }[],
) {
  const operations = items.flatMap((item) =>
    item.price === undefined
      ? []
      : [
          {
            updateOne: {
              filter: { itemId: item._id, effectiveFrom: ymdToDate(toYmd(item.createdAt)) },
              update: {
                $setOnInsert: {
                  itemId: item._id,
                  price: item.price,
                  effectiveFrom: ymdToDate(toYmd(item.createdAt)),
                  note: "Giá hiện có trước khi bật quản lý lịch sử giá.",
                },
              },
              upsert: true,
            },
          },
        ],
  );
  if (operations.length > 0) await ItemPriceVersion.bulkWrite(operations);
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
  options: { replaceSameDay?: boolean } = {},
) {
  const item = await Item.findById(itemId).select("price category capabilities isActive createdAt").lean();
  if (!item) throw new Error("ITEM_NOT_FOUND");
  if (!item.isActive) throw new Error("ITEM_INACTIVE");
  if (!itemHasManagedPrice(item)) throw new Error("ITEM_PRICE_CATEGORY_INVALID");

  await seedLegacyPrice(itemId, item.price, item.createdAt, createdBy);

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

  await syncCurrentItemPrice(itemId);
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

  const items = await Item.find(itemFilter).select("_id code name spec price createdAt").lean();
  await backfillLegacyItemPrices(items);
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

export async function getItemPricesForReport(
  items: { _id: Types.ObjectId; price?: Types.Decimal128; createdAt: Date }[],
  through: Date,
) {
  const versions = await ItemPriceVersion.find({
    itemId: { $in: items.map((item) => item._id) },
    effectiveFrom: { $lte: through },
  })
    .sort({ itemId: 1, effectiveFrom: 1, _id: 1 })
    .lean();
  const byItem = new Map<string, { effectiveFrom: Date; price: string }[]>(
    items.map((item) => [
      String(item._id),
      item.price === undefined
        ? []
        : [{ effectiveFrom: ymdToDate(toYmd(item.createdAt)), price: item.price.toString() }],
    ]),
  );
  for (const version of versions) {
    const key = String(version.itemId);
    const list = byItem.get(key) ?? [];
    const legacyIndex = list.findIndex((entry) => entry.effectiveFrom.getTime() === version.effectiveFrom.getTime());
    if (legacyIndex === -1) list.push({ effectiveFrom: version.effectiveFrom, price: version.price.toString() });
    else list[legacyIndex] = { effectiveFrom: version.effectiveFrom, price: version.price.toString() };
    list.sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime());
    byItem.set(key, list);
  }
  return byItem;
}

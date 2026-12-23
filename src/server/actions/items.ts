"use server";

import { itemHasManagedPrice } from "@/lib/wms/constants";
import { todayYmd, ymdToDate } from "@/lib/wms/format";
import { can } from "@/lib/wms/permissions";
import { run } from "@/server/lib/action";
import { createInitialItemPrice, createItemPriceVersion } from "@/server/lib/item-price-service";
import {
  createItem,
  deleteItem,
  listItems,
  listItemsPage,
  setItemActive,
  updateItem,
  withItemCapabilities,
} from "@/server/lib/item-service";
import {
  itemCreateSchema,
  itemFilterSchema,
  itemPageFilterSchema,
  itemUpdateSchema,
  objectId,
} from "@/server/lib/schemas";
import { Item } from "@/server/models/item";

function withoutPrice<T extends { price?: unknown }>(item: T) {
  const result = { ...item };
  delete result.price;
  return result;
}

export async function listItemsAction(input: unknown = {}) {
  return run("item:read", async (user) => {
    const items = await listItems(itemFilterSchema.parse(input));
    return can(user.role, "item:price:read") ? items : items.map(withoutPrice);
  });
}

export async function listItemsPageAction(input: unknown = {}) {
  return run("item:read", async (user) => {
    const result = await listItemsPage(itemPageFilterSchema.parse(input));
    return can(user.role, "item:price:read") ? result : { ...result, rows: result.rows.map(withoutPrice) };
  });
}

export async function getItemAction(itemId: unknown) {
  return run("item:read", async (user) => {
    const item = await Item.findById(objectId.parse(itemId)).lean();
    if (!item) return item;
    const normalized = withItemCapabilities(item);
    return can(user.role, "item:price:read") ? normalized : withoutPrice(normalized);
  });
}

export async function createItemAction(input: unknown) {
  return run("item:write", async (user) => {
    const data = itemCreateSchema.parse(input);
    if (data.price !== undefined && !can(user.role, "item:price:read")) throw new Error("FORBIDDEN");
    const item = await createItem(data);
    if (data.price !== undefined && itemHasManagedPrice(item)) {
      await createInitialItemPrice(String(item._id), data.price, item.createdAt, user.id);
    }
    return { id: String(item._id) };
  });
}

export async function updateItemAction(itemId: unknown, input: unknown) {
  return run("item:write", async (user) => {
    const patch = itemUpdateSchema.parse(input);
    if (!can(user.role, "item:price:read")) {
      if (patch.price !== undefined) throw new Error("FORBIDDEN");
      delete patch.price;
    }
    const id = objectId.parse(itemId);
    const nextPrice = patch.price;
    delete patch.price;
    const current = await getNormalizedItem(id);
    if (nextPrice !== undefined && !current.isActive) throw new Error("ITEM_INACTIVE");
    const updated = await updateItem(id, patch);
    if (nextPrice !== undefined) {
      if (itemHasManagedPrice(updated)) {
        await createItemPriceVersion(id, { price: nextPrice, effectiveFrom: ymdToDate(todayYmd()) }, user.id, {
          replaceSameDay: true,
        });
      } else {
        await updateItem(id, { price: nextPrice });
      }
    }
    const item = await getNormalizedItem(id);
    return can(user.role, "item:price:read") ? item : withoutPrice(item);
  });
}

async function getNormalizedItem(itemId: string) {
  const item = await Item.findById(itemId).lean();
  if (!item) throw new Error("ITEM_NOT_FOUND");
  return withItemCapabilities(item);
}

export async function setItemActiveAction(itemId: unknown, isActive: unknown) {
  return run("item:write", async () => {
    await setItemActive(objectId.parse(itemId), Boolean(isActive));
    return null;
  });
}

export async function deleteItemAction(itemId: unknown) {
  return run("item:delete", async () => {
    await deleteItem(objectId.parse(itemId));
    return null;
  });
}

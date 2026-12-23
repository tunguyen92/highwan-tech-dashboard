"use server";

import { ymdToDate } from "@/lib/wms/format";
import { can } from "@/lib/wms/permissions";
import { run } from "@/server/lib/action";
import { createItemPriceVersion, listItemPriceVersions } from "@/server/lib/item-price-service";
import { itemPriceCreateSchema, itemPriceFilterSchema } from "@/server/lib/schemas";

export async function listItemPriceVersionsAction(input: unknown = {}) {
  return run("item:price:read", () => listItemPriceVersions(itemPriceFilterSchema.parse(input)));
}

export async function createItemPriceVersionAction(input: unknown) {
  return run("item:write", async (user) => {
    if (!can(user.role, "item:price:read")) throw new Error("FORBIDDEN");
    const data = itemPriceCreateSchema.parse(input);
    return createItemPriceVersion(
      data.itemId,
      {
        price: data.price,
        effectiveFrom: ymdToDate(data.effectiveFrom),
        note: data.note,
      },
      user.id,
    );
  });
}

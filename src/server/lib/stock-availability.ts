import Decimal from "decimal.js";
import type { ClientSession } from "mongoose";

import { Inventory } from "@/server/models/inventory";
import { Item } from "@/server/models/item";

export type StockRequirement = {
  itemId: string;
  quantity: Decimal;
};

export type StockShortage = {
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: string;
  required: string;
  available: string;
  missing: string;
};

export async function getStockShortages(requirements: StockRequirement[], session?: ClientSession) {
  const requiredByItemId = new Map<string, Decimal>();
  for (const requirement of requirements) {
    if (requirement.quantity.lte(0)) continue;
    requiredByItemId.set(
      requirement.itemId,
      (requiredByItemId.get(requirement.itemId) ?? new Decimal(0)).plus(requirement.quantity),
    );
  }
  if (requiredByItemId.size === 0) return [];

  const itemIds = [...requiredByItemId.keys()];
  const [items, inventories] = await Promise.all([
    Item.find({ _id: { $in: itemIds } })
      .session(session ?? null)
      .lean(),
    Inventory.find({ itemId: { $in: itemIds } })
      .session(session ?? null)
      .lean(),
  ]);
  const availableByItemId = new Map(
    inventories.map((inventory) => [String(inventory.itemId), new Decimal(inventory.onHand.toString())]),
  );

  return items
    .flatMap((item): StockShortage[] => {
      const itemId = String(item._id);
      const required = requiredByItemId.get(itemId) ?? new Decimal(0);
      const available = availableByItemId.get(itemId) ?? new Decimal(0);
      if (available.gte(required)) return [];
      return [
        {
          itemId,
          itemCode: item.code,
          itemName: item.name,
          unit: item.unit,
          required: required.toString(),
          available: available.toString(),
          missing: required.minus(available).toString(),
        },
      ];
    })
    .sort((a, b) => a.itemCode.localeCompare(b.itemCode));
}

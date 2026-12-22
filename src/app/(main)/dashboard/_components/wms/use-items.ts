"use client";

import { useQuery } from "@tanstack/react-query";

import { unwrapAs } from "@/lib/wms/action-client";
import type { ItemCapability, ItemCategory } from "@/lib/wms/constants";
import type { ItemDTO } from "@/lib/wms/types";
import { listItemsAction } from "@/server/actions/items";

import { useWmsUser } from "./user-context";

type ItemFilters = {
  category?: ItemCategory;
  categories?: ItemCategory[];
  capability?: ItemCapability;
  productionLine?: string;
  includeInactive?: boolean;
  enabled?: boolean;
};

/** Loads item options with optional category, capability and production-line filters. */
export function useItems({
  category,
  categories,
  capability,
  productionLine,
  includeInactive = false,
  enabled = true,
}: ItemFilters = {}) {
  const user = useWmsUser();
  const queryCategories = categories ? [...categories].sort() : undefined;
  const query = useQuery({
    queryKey: [
      "wms",
      user.id,
      user.role,
      "items",
      category ?? null,
      queryCategories ?? null,
      capability ?? null,
      productionLine ?? null,
      includeInactive,
    ],
    queryFn: async () => {
      const items = await unwrapAs<ItemDTO[]>(
        listItemsAction({ category, categories: queryCategories, capability, productionLine, includeInactive }),
      );
      if (items === null) throw new Error("Failed to load items.");
      return items;
    },
    enabled,
    staleTime: 30 * 60_000,
    gcTime: 30 * 60_000,
    retry: false,
  });

  return {
    items: query.data ?? [],
    loading: query.isFetching,
    failed: query.isError && query.data === undefined,
    reload: () => void query.refetch(),
  };
}

"use client";

import { useQuery } from "@tanstack/react-query";

import { unwrapAs } from "@/lib/wms/action-client";
import type { ItemType } from "@/lib/wms/constants";
import type { ItemDTO } from "@/lib/wms/types";
import { listItemsAction } from "@/server/actions/items";

import { useWmsUser } from "./user-context";

type ItemFilters = {
  type?: ItemType;
  types?: ItemType[];
  productionLine?: string;
  includeInactive?: boolean;
  enabled?: boolean;
};

/** Loads item options with optional type and production-line filters. */
export function useItems({ type, types, productionLine, includeInactive = false, enabled = true }: ItemFilters = {}) {
  const user = useWmsUser();
  const queryTypes = types ? [...types].sort() : undefined;
  const query = useQuery({
    queryKey: [
      "wms",
      user.id,
      user.role,
      "items",
      type ?? null,
      queryTypes ?? null,
      productionLine ?? null,
      includeInactive,
    ],
    queryFn: async () => {
      const items = await unwrapAs<ItemDTO[]>(
        listItemsAction({ type, types: queryTypes, productionLine, includeInactive }),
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

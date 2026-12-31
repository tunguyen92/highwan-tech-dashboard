"use client";

import { useQueries, useQueryClient } from "@tanstack/react-query";

import { useWmsUser } from "@/app/(main)/dashboard/_components/wms/user-context";
import { useT } from "@/lib/i18n/provider";
import { unwrapAs } from "@/lib/wms/action-client";
import type { ItemDTO } from "@/lib/wms/types";
import { getItemAction } from "@/server/actions/items";

export function useSelectedItems(itemIds: string[]) {
  const user = useWmsUser();
  const t = useT();
  const queryClient = useQueryClient();
  const selectedQueries = useQueries({
    queries: [...new Set(itemIds)].map((id) => ({
      queryKey: ["wms", user.id, user.role, "selected-item", id],
      queryFn: async () => {
        const result = getItemAction(id).then((response) =>
          response.ok && !response.data
            ? { ok: false as const, code: "ITEM_NOT_FOUND", message: t("Item not found") }
            : response,
        );
        const item = await unwrapAs<ItemDTO>(result);
        if (!item) throw new Error("Failed to load selected item.");
        return item;
      },
      staleTime: 30 * 60_000,
      retry: false,
    })),
  });
  return {
    items: selectedQueries.flatMap((query) => (query.data ? [query.data] : [])),
    loading: selectedQueries.some((query) => query.isFetching),
    failed: selectedQueries.some((query) => query.isError),
    rememberItem: (item: ItemDTO) =>
      queryClient.setQueryData(["wms", user.id, user.role, "selected-item", item._id], item),
  };
}

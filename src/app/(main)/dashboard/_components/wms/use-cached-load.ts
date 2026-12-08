"use client";

import { useQuery } from "@tanstack/react-query";

import { useWmsUser } from "./user-context";

const CACHE_TIME = {
  catalog: 30 * 60_000,
  warehouse: 5 * 60_000,
  report: 10 * 60_000,
} as const;

export function useCachedLoad<T>(
  name: string,
  category: keyof typeof CACHE_TIME,
  loader: () => Promise<T | null>,
  deps: readonly unknown[],
) {
  const user = useWmsUser();
  const query = useQuery({
    queryKey: ["wms", user.id, user.role, name, ...deps],
    queryFn: async () => {
      const result = await loader();
      if (result === null) throw new Error(`Failed to load ${name}`);
      return result;
    },
    staleTime: CACHE_TIME[category],
    gcTime: CACHE_TIME[category],
    retry: false,
  });

  async function fetchFresh() {
    const result = await query.refetch();
    return result.isError ? null : (result.data ?? null);
  }

  return {
    data: query.data,
    loading: query.isPending,
    failed: query.isError && query.data === undefined,
    refreshing: query.isFetching,
    reload: () => void query.refetch(),
    fetchFresh,
  };
}

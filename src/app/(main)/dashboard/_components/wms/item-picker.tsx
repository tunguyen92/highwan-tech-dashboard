"use client";

import { type ComponentProps, useEffect, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, ChevronsUpDown, Search } from "lucide-react";

import { useWmsUser } from "@/app/(main)/dashboard/_components/wms/user-context";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/i18n/provider";
import { unwrapAs } from "@/lib/wms/action-client";
import { ITEM_CATEGORY_LABEL, type ItemCapability, type ItemCategory } from "@/lib/wms/constants";
import type { ItemDTO } from "@/lib/wms/types";
import { listItemsPageAction } from "@/server/actions/items";

import { useSelectedItems } from "./use-selected-items";

const PAGE_SIZE = 20;

export function ItemPicker({
  value,
  allowedCategories,
  capability,
  productionLine,
  excludeIds = [],
  placeholder,
  disabled,
  className,
  id,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  onChange,
}: Pick<ComponentProps<"button">, "id" | "aria-invalid" | "aria-describedby"> & {
  value: string | null;
  allowedCategories?: ItemCategory[];
  capability?: ItemCapability;
  productionLine?: string;
  excludeIds?: string[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  onChange: (item: ItemDTO) => void;
}) {
  const t = useT();
  const isMobile = useIsMobile();
  const user = useWmsUser();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const {
    items: selectedItems,
    loading: selectedLoading,
    failed: selectedFailed,
    rememberItem,
  } = useSelectedItems(value && !placeholder ? [value] : []);
  const selected = selectedItems[0];
  const categories = allowedCategories ? [...allowedCategories].sort() : undefined;
  const excluded = [...new Set(excludeIds)].sort();
  const query = useQuery({
    queryKey: [
      "wms",
      user.id,
      user.role,
      "picker-items",
      categories,
      capability,
      productionLine,
      excluded,
      search,
      page,
    ],
    queryFn: async () => {
      const result = await unwrapAs<{ rows: ItemDTO[]; total: number }>(
        listItemsPageAction({
          q: search,
          page,
          pageSize: PAGE_SIZE,
          categories,
          capability,
          productionLine,
          excludeIds: excluded,
        }),
      );
      if (!result) throw new Error("Failed to load items.");
      return result;
    },
    enabled: open,
    retry: false,
    staleTime: 30 * 60_000,
  });
  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : undefined;
  useEffect(() => {
    if (totalPages !== undefined && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function submitSearch() {
    setPage(1);
    setSearch(input.trim());
  }

  let triggerText = placeholder ?? t("Select an item...");
  if (selected) triggerText = `${selected.code} · ${selected.name}${selected.spec ? ` · ${selected.spec}` : ""}`;
  else if (!placeholder && selectedLoading) triggerText = t("Loading...");
  else if (!placeholder && selectedFailed) triggerText = t("Something went wrong, please try again.");

  const trigger = (
    <Button
      type="button"
      id={id}
      variant="outline"
      role="combobox"
      aria-invalid={ariaInvalid}
      aria-describedby={ariaDescribedBy}
      aria-expanded={open}
      disabled={disabled}
      className={cn("w-full justify-between font-normal", className)}
    >
      <span className="truncate">{triggerText}</span>
      <ChevronsUpDown className="opacity-50" />
    </Button>
  );
  const content = (
    <Command shouldFilter={false}>
      <div className="flex items-center">
        <div className="min-w-0 flex-1">
          <CommandInput
            value={input}
            onValueChange={setInput}
            maxLength={100}
            placeholder={t("Search by code, name, or specifications...")}
            onKeyDown={(event) => {
              if (event.key === "Enter" && input.trim() !== search) {
                event.preventDefault();
                event.stopPropagation();
                submitSearch();
              }
            }}
          />
        </div>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("Search")} onClick={submitSearch}>
          <Search />
        </Button>
      </div>
      <div className="text-muted-foreground px-3 pt-2 text-xs tabular-nums" aria-live="polite">
        {query.data && !query.isError ? t("{count} results", { count: query.data.total }) : null}
      </div>
      <CommandList>
        <CommandEmpty>
          {query.isFetching && t("Loading...")}
          {!query.isFetching && query.isError && t("Something went wrong, please try again.")}
          {!query.isFetching && !query.isError && t("No item found.")}
        </CommandEmpty>
        <CommandGroup>
          {(query.data?.rows ?? []).map((item) => (
            <CommandItem
              key={item._id}
              value={item._id}
              onSelect={() => {
                rememberItem(item);
                onChange(item);
                setOpen(false);
              }}
            >
              <Check className={item._id === value ? "opacity-100" : "opacity-0"} />
              <div className="grid min-w-0 flex-1">
                <span className="truncate font-medium">{item.code}</span>
                <span className="text-muted-foreground truncate text-xs">
                  {item.name}
                  {item.spec ? ` · ${item.spec}` : ""} · {item.unit} · {t(ITEM_CATEGORY_LABEL[item.category])}
                </span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
      <div className="flex items-center justify-between p-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page === 1 || query.isFetching}
          onClick={() => setPage(page - 1)}
        >
          {t("Previous")}
        </Button>
        <span className="text-muted-foreground text-center text-xs whitespace-nowrap tabular-nums" aria-live="polite">
          {query.data && !query.isError
            ? t("Page {page} of {totalPages}", {
                page,
                totalPages: totalPages ?? 1,
              })
            : null}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={query.isFetching || !query.data || page * PAGE_SIZE >= query.data.total}
          onClick={() => setPage(page + 1)}
        >
          {t("Next")}
        </Button>
      </div>
    </Command>
  );

  if (isMobile) {
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>{trigger}</DialogTrigger>
        <DialogContent className="max-h-[90dvh] w-[min(380px,90vw)] gap-0 overflow-y-auto p-0">
          <DialogHeader className="px-4 pt-4 pr-12">
            <DialogTitle>{t("Select an item...")}</DialogTitle>
            <DialogDescription className="sr-only">{t("Search by code, name, or specifications...")}</DialogDescription>
          </DialogHeader>
          {content}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-[min(380px,90vw)] p-0" align="start">
        {content}
      </PopoverContent>
    </Popover>
  );
}

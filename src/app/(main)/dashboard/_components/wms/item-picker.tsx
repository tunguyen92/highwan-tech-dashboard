"use client";

import { type ComponentProps, useState } from "react";

import { Check, ChevronsUpDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/i18n/provider";
import { ITEM_CATEGORY_LABEL, type ItemCapability, type ItemCategory, itemHasCapability } from "@/lib/wms/constants";
import type { ItemDTO } from "@/lib/wms/types";

type ItemPickerProps = Pick<ComponentProps<"button">, "id" | "aria-invalid" | "aria-describedby"> & {
  items: ItemDTO[];
  value: string | null;
  onChange: (item: ItemDTO) => void;
  /** Restrict the choices to these item categories */
  allowedCategories?: ItemCategory[];
  /** Restrict the choices to items supporting this operation */
  capability?: ItemCapability;
  /** Hide these item ids (e.g. the BOM's own output item) */
  excludeIds?: string[];
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  loadError?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
};

export function ItemPicker({
  items,
  value,
  onChange,
  allowedCategories,
  capability,
  excludeIds,
  placeholder,
  disabled,
  loading,
  loadError,
  onOpenChange,
  className,
  id,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: ItemPickerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const options = items.filter(
    (item) =>
      (!allowedCategories || allowedCategories.includes(item.category)) &&
      (!capability || itemHasCapability(item, capability)) &&
      !excludeIds?.includes(item._id),
  );
  const selected = items.find((item) => item._id === value);

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        onOpenChange?.(nextOpen);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          id={id}
          variant="outline"
          role="combobox"
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          aria-expanded={open}
          disabled={disabled}
          className={`w-full justify-between font-normal ${className ?? ""}`}
        >
          <span className="truncate">
            {selected ? (
              <>
                <span className="font-medium">{selected.code}</span>
                <span className="text-muted-foreground"> · {selected.name}</span>
                {selected.spec ? <span className="text-muted-foreground"> · {selected.spec}</span> : null}
              </>
            ) : (
              <span className="text-muted-foreground">{placeholder ?? t("Select an item...")}</span>
            )}
          </span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(380px,90vw)] p-0" align="start">
        <Command>
          <CommandInput placeholder={t("Search by code, name, or specifications...")} />
          <CommandList>
            <CommandEmpty>
              {loading
                ? t("Loading...")
                : loadError
                  ? t("Something went wrong, please try again.")
                  : t("No item found.")}
            </CommandEmpty>
            <CommandGroup>
              {options.map((item) => (
                <CommandItem
                  key={item._id}
                  value={`${item.code} ${item.name} ${item.spec ?? ""}`}
                  keywords={[item.code, item.name, item.spec ?? ""]}
                  onSelect={() => {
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
        </Command>
      </PopoverContent>
    </Popover>
  );
}

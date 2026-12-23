"use client";

import { useRef } from "react";

import { useRouter } from "next/navigation";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { QtyInput } from "@/app/(main)/dashboard/_components/wms/qty-input";
import { useCan } from "@/app/(main)/dashboard/_components/wms/user-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrapAs } from "@/lib/wms/action-client";
import {
  DEFAULT_ITEM_CAPABILITIES,
  ITEM_CATEGORY_LABEL,
  type ItemCategory,
  isQuantityValidForUnit,
  itemCapabilities,
  QTY_MAX_DECIMAL_PLACES,
} from "@/lib/wms/constants";
import { formatPrice, parsePriceInput } from "@/lib/wms/format";
import type { ItemDTO } from "@/lib/wms/types";
import { createBomDraftAction } from "@/server/actions/boms";
import { createItemAction, updateItemAction } from "@/server/actions/items";

const blankToUndefined = (value: string) => (value.trim() === "" ? undefined : value.trim());
const ITEM_UNITS = ["BOTTLE", "BOX", "EA", "KG", "M", "PRODUCT", "ROLL", "SET", "TIN"];
const PRODUCTION_LINES = ["BIDET", "AL", "LW ASSY", "LW/BT", "BLOWER", "FUSE ASSY"];
const includeCurrentOption = (options: string[], current?: string) =>
  current && !options.includes(current) ? [current, ...options] : options;
const itemCategoryValues = Object.keys(ITEM_CATEGORY_LABEL) as [ItemCategory, ...ItemCategory[]];
const quantityPattern = new RegExp(`^\\d+(\\.\\d{1,${QTY_MAX_DECIMAL_PLACES}})?$`);
const pricePattern = /^\d+(\.\d{1,2})?$/;
const capabilityFields = [
  { key: "purchase", label: "Can receive purchases" },
  { key: "sell", label: "Can be sold" },
  { key: "manufacture", label: "Can be manufactured / produced" },
  { key: "consume", label: "Can be consumed in production" },
] as const;

const itemFormSchema = z
  .object({
    code: z.string().trim().min(1, "Enter the code.").max(50),
    name: z.string().trim().min(1, "Enter the name.").max(200),
    spec: z.string().max(100),
    productionLine: z.string().max(100),
    price: z
      .string()
      .max(100)
      .refine((value) => value === "" || pricePattern.test(value), "Enter a price with up to 2 decimal places."),
    category: z.enum(itemCategoryValues),
    capabilities: z
      .object({
        purchase: z.boolean(),
        sell: z.boolean(),
        manufacture: z.boolean(),
        consume: z.boolean(),
      })
      .refine((capabilities) => Object.values(capabilities).some(Boolean), "Select at least one capability."),
    unit: z.string().trim().min(1, "Select a unit.").max(20),
    minStock: z.string().refine((value) => value === "" || quantityPattern.test(value), "Enter a valid quantity."),
    exclude: z.boolean(),
    packSize: z.string().max(100),
    note: z.string().max(500),
  })
  .superRefine(({ category, capabilities, unit, minStock }, ctx) => {
    if (minStock !== "" && quantityPattern.test(minStock) && !isQuantityValidForUnit(minStock, unit)) {
      ctx.addIssue({
        code: "custom",
        message: "Quantity has more decimal places than allowed",
        path: ["minStock"],
      });
    }
    if (category === "MATERIAL" && capabilities.sell) {
      ctx.addIssue({
        code: "custom",
        message: "Raw materials cannot be enabled for sale.",
        path: ["capabilities", "sell"],
      });
    }
  });

type ItemFormValues = z.infer<typeof itemFormSchema>;

/** Create / edit one item. Mounted with a `key`, so its state always starts from the given item. */
export function ItemFormDialog({
  item,
  onClose,
  onSaved,
}: {
  item: ItemDTO | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const canWriteBom = useCan("bom:write");
  const canManagePrice = useCan("item:price:read");
  const priceInputRef = useRef<HTMLInputElement>(null);
  const form = useForm<ItemFormValues>({
    resolver: zodResolver(itemFormSchema),
    mode: "onChange",
    defaultValues: {
      code: item?.code ?? "",
      name: item?.name ?? "",
      spec: item?.spec ?? "",
      productionLine: item?.productionLine ?? "",
      price: item?.price ?? "",
      category: item?.category ?? "MATERIAL",
      capabilities: itemCapabilities({
        category: item?.category ?? "MATERIAL",
        capabilities: item?.capabilities,
      }),
      unit: item?.unit ?? "",
      minStock: item?.minStock ?? "0",
      exclude: item?.excludeFromReconciliation ?? false,
      packSize: item?.packSize ?? "",
      note: item?.note ?? "",
    },
  });
  const { errors, isSubmitting, isValid } = form.formState;
  const category = form.watch("category");
  const productionLines = includeCurrentOption(PRODUCTION_LINES, item?.productionLine);
  const units = includeCurrentOption(ITEM_UNITS, item?.unit);

  async function createBom(itemId: string) {
    const result = await unwrapAs<{ id: string }>(invalidateWmsAfter(createBomDraftAction(itemId, []), queryClient));
    if (result) {
      toast.success(t("Draft created. Now add the components."));
      router.push(`/dashboard/warehouse/boms/${result.id}`);
    }
  }

  async function submit(values: ItemFormValues) {
    const payload = {
      code: values.code.trim(),
      name: values.name.trim(),
      spec: blankToUndefined(values.spec),
      productionLine: blankToUndefined(values.productionLine),
      ...(canManagePrice && item?.isActive !== false ? { price: blankToUndefined(values.price) } : {}),
      category: values.category,
      capabilities: values.capabilities,
      unit: values.unit.trim(),
      minStock: values.minStock === "" ? "0" : values.minStock,
      excludeFromReconciliation: values.exclude,
      packSize: blankToUndefined(values.packSize),
      note: blankToUndefined(values.note),
    };

    const result = await unwrapAs<{ id: string } | ItemDTO>(
      invalidateWmsAfter<unknown>(item ? updateItemAction(item._id, payload) : createItemAction(payload), queryClient),
    );
    if (result !== null) {
      const createdItemId = !item && "id" in result ? result.id : null;
      if (createdItemId && values.capabilities.manufacture) {
        toast.warning(t("Item {code} was added without a BOM.", { code: values.code.trim() }), {
          description: canWriteBom
            ? t("Create a BOM before using this item in production.")
            : t("Ask a manager to create a BOM before using this item in production."),
          ...(canWriteBom
            ? {
                action: {
                  label: t("Create BOM"),
                  onClick: () => {
                    void createBom(createdItemId);
                  },
                },
              }
            : {}),
        });
      } else {
        toast.success(item ? t("Item saved.") : t("Item added."));
      }
      onSaved();
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{item ? t("Edit item {code}", { code: item.code }) : t("Add item")}</DialogTitle>
          <DialogDescription>
            {t("Code, category and unit are locked once the item has vouchers, stock transactions or a BOM.")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!errors.code}>
                <FieldLabel htmlFor="item-code">{t("Code")} *</FieldLabel>
                <Input id="item-code" maxLength={50} aria-invalid={!!errors.code} {...form.register("code")} />
                {errors.code?.message ? <FieldError>{t(errors.code.message)}</FieldError> : null}
              </Field>
              <Controller
                control={form.control}
                name="category"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="item-category">{t("Category")} *</FieldLabel>
                    <Select
                      name={field.name}
                      value={field.value}
                      onValueChange={(nextCategory) => {
                        field.onChange(nextCategory);
                        form.setValue(
                          "capabilities",
                          { ...DEFAULT_ITEM_CAPABILITIES[nextCategory as ItemCategory] },
                          { shouldDirty: true, shouldValidate: true },
                        );
                      }}
                    >
                      <SelectTrigger
                        id="item-category"
                        className="w-full"
                        ref={field.ref}
                        onBlur={field.onBlur}
                        aria-invalid={fieldState.invalid}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {(Object.keys(ITEM_CATEGORY_LABEL) as ItemCategory[]).map((key) => (
                            <SelectItem key={key} value={key}>
                              {t(ITEM_CATEGORY_LABEL[key])}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                  </Field>
                )}
              />
            </div>

            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="item-name">{t("Name")} *</FieldLabel>
              <Input id="item-name" maxLength={200} aria-invalid={!!errors.name} {...form.register("name")} />
              {errors.name?.message ? <FieldError>{t(errors.name.message)}</FieldError> : null}
            </Field>

            <Field data-invalid={!!errors.spec}>
              <FieldLabel htmlFor="item-spec">{t("Spec")}</FieldLabel>
              <Input id="item-spec" maxLength={100} aria-invalid={!!errors.spec} {...form.register("spec")} />
              {errors.spec?.message ? <FieldError>{t(errors.spec.message)}</FieldError> : null}
            </Field>

            <Controller
              control={form.control}
              name="productionLine"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="item-production-line">{t("Production line")}</FieldLabel>
                  <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger
                      id="item-production-line"
                      className="w-full"
                      ref={field.ref}
                      onBlur={field.onBlur}
                      aria-invalid={fieldState.invalid}
                    >
                      <SelectValue placeholder={t("Select production line")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {productionLines.map((value) => (
                          <SelectItem key={value} value={value}>
                            {value}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                </Field>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="unit"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="item-unit">{t("Unit of measure")} *</FieldLabel>
                    <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger
                        id="item-unit"
                        className="w-full"
                        ref={field.ref}
                        onBlur={field.onBlur}
                        aria-invalid={fieldState.invalid}
                      >
                        <SelectValue placeholder={t("Select a unit")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {units.map((value) => (
                            <SelectItem key={value} value={value}>
                              {t(value)}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="minStock"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="item-min">{t("Minimum stock")}</FieldLabel>
                    <QtyInput
                      id="item-min"
                      ref={field.ref}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      aria-invalid={fieldState.invalid}
                    />
                    {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                  </Field>
                )}
              />
            </div>
            <FieldDescription>
              {t("Only M and KG units accept fractional quantities; all other units must be whole numbers.")}
            </FieldDescription>

            <FieldSet data-invalid={Boolean(errors.capabilities?.root || errors.capabilities?.sell)}>
              <FieldLegend>{t("Item capabilities")}</FieldLegend>
              <FieldDescription>
                {t("Capabilities control which inventory and production operations accept this item.")}
              </FieldDescription>
              <FieldGroup className="grid gap-3 sm:grid-cols-2">
                {capabilityFields.map(({ key, label }) => (
                  <Controller
                    key={key}
                    control={form.control}
                    name={`capabilities.${key}`}
                    render={({ field, fieldState }) => (
                      <Field orientation="horizontal" data-invalid={fieldState.invalid}>
                        <Switch
                          id={`item-capability-${key}`}
                          name={field.name}
                          checked={field.value}
                          disabled={key === "sell" && category === "MATERIAL"}
                          onCheckedChange={field.onChange}
                          onBlur={field.onBlur}
                          aria-invalid={fieldState.invalid}
                        />
                        <FieldLabel htmlFor={`item-capability-${key}`} className="font-normal">
                          {t(label)}
                        </FieldLabel>
                        {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                      </Field>
                    )}
                  />
                ))}
              </FieldGroup>
              {errors.capabilities?.root?.message ? (
                <FieldError>{t(errors.capabilities.root.message)}</FieldError>
              ) : null}
            </FieldSet>

            <div className={canManagePrice && item?.isActive !== false ? "grid gap-4 sm:grid-cols-2" : "grid gap-4"}>
              {canManagePrice && item?.isActive !== false ? (
                <Controller
                  control={form.control}
                  name="price"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="item-price">{t("Price (VND)")}</FieldLabel>
                      <Input
                        id="item-price"
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={100}
                        ref={(element) => {
                          field.ref(element);
                          priceInputRef.current = element;
                        }}
                        value={formatPrice(field.value)}
                        onBlur={field.onBlur}
                        onChange={(event) => {
                          const input = event.currentTarget.value;
                          const caret = event.currentTarget.selectionStart ?? input.length;
                          const nextPrice = parsePriceInput(input);
                          const nextCaret = formatPrice(parsePriceInput(input.slice(0, caret))).length;
                          field.onChange(nextPrice);
                          requestAnimationFrame(() => priceInputRef.current?.setSelectionRange(nextCaret, nextCaret));
                        }}
                        aria-invalid={fieldState.invalid}
                      />
                      {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                    </Field>
                  )}
                />
              ) : null}
              <Field data-invalid={!!errors.packSize}>
                <FieldLabel htmlFor="item-pack">{t("Packaging (reference only)")}</FieldLabel>
                <Input
                  id="item-pack"
                  maxLength={100}
                  placeholder={t("e.g. box of 20 pieces")}
                  aria-invalid={!!errors.packSize}
                  {...form.register("packSize")}
                />
                {errors.packSize?.message ? <FieldError>{t(errors.packSize.message)}</FieldError> : null}
              </Field>
            </div>

            <Controller
              control={form.control}
              name="exclude"
              render={({ field, fieldState }) => (
                <Field orientation="horizontal" data-invalid={fieldState.invalid}>
                  <Switch
                    id="item-exclude"
                    name={field.name}
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    onBlur={field.onBlur}
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldLabel htmlFor="item-exclude" className="font-normal">
                    {t("Exclude from BOM reconciliation (glue, solder, small consumables)")}
                  </FieldLabel>
                  {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                </Field>
              )}
            />

            <Field data-invalid={!!errors.note}>
              <FieldLabel htmlFor="item-note">{t("Notes")}</FieldLabel>
              <Textarea id="item-note" maxLength={500} aria-invalid={!!errors.note} {...form.register("note")} />
              {errors.note?.message ? <FieldError>{t(errors.note.message)}</FieldError> : null}
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              {t("Close")}
            </Button>
            <Button type="submit" disabled={isSubmitting || (!item && !isValid)}>
              {isSubmitting ? <Spinner /> : null}
              {t("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

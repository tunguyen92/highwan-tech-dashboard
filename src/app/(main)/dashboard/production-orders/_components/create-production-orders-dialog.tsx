"use client";

import { useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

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
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrap, unwrapAs } from "@/lib/wms/action-client";
import {
  ITEM_TYPE,
  isQuantityValidForUnit,
  PRODUCTION_ORDER_BATCH_LIMIT,
  SALE_PRODUCTION_LINE_NAMES,
} from "@/lib/wms/constants";
import { formatQty } from "@/lib/wms/format";
import type { StockShortage } from "@/lib/wms/types";
import { checkProductionOrderStockAction, createProductionOrdersAction } from "@/server/actions/production-orders";

import { ConfirmDialog } from "../../_components/wms/confirm-dialogs";
import { ItemPicker } from "../../_components/wms/item-picker";
import { QtyInput } from "../../_components/wms/qty-input";
import { useItems } from "../../_components/wms/use-items";

const schema = z.object({
  productionLine: z.enum(SALE_PRODUCTION_LINE_NAMES),
  note: z.string().max(1000),
  orders: z
    .array(
      z.object({
        productId: z.string().min(1, "Select a finished or semi-finished item."),
        plannedQuantity: z.string().min(1, "Enter the planned quantity."),
      }),
    )
    .min(1)
    .max(PRODUCTION_ORDER_BATCH_LIMIT),
});
type Values = z.infer<typeof schema>;

export function CreateProductionOrdersDialog({
  initialLine,
  onClose,
  onCreated,
}: {
  initialLine?: string;
  onClose: () => void;
  onCreated: (line: string, ids: string[]) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [stockWarning, setStockWarning] = useState<{
    values: Values;
    shortages: StockShortage[];
  } | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      productionLine: SALE_PRODUCTION_LINE_NAMES.find((line) => line === initialLine) ?? SALE_PRODUCTION_LINE_NAMES[0],
      note: "",
      orders: [{ productId: "", plannedQuantity: "" }],
    },
  });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "orders",
  });
  const orders = useWatch({ control: form.control, name: "orders" });
  const productionLine = useWatch({
    control: form.control,
    name: "productionLine",
  });
  const {
    items: products,
    loading: productsLoading,
    failed: productsFailed,
  } = useItems({
    types: [ITEM_TYPE.PRODUCT, ITEM_TYPE.SEMI],
    productionLine,
    enabled: productPickerOpen,
  });
  const { errors, isSubmitting } = form.formState;

  function validate(values: Values) {
    let invalid = false;
    values.orders.forEach((order, index) => {
      const product = products.find((item) => item._id === order.productId);
      if (!product) {
        form.setError(`orders.${index}.productId`, {
          message: "Select a finished or semi-finished item.",
        });
        invalid = true;
        return;
      }
      if (!isQuantityValidForUnit(order.plannedQuantity, product.unit) || !/[1-9]/.test(order.plannedQuantity)) {
        form.setError(`orders.${index}.plannedQuantity`, {
          message: "Enter a positive quantity valid for the unit.",
        });
        invalid = true;
      }
    });
    return !invalid;
  }

  async function createOrders(values: Values) {
    const result = await unwrap(invalidateWmsAfter(createProductionOrdersAction(values), queryClient));
    if (!result) return;
    toast.success(t(values.orders.length === 1 ? "Production order created." : "Production orders created."));
    onCreated(values.productionLine, result.ids);
  }

  async function submit(values: Values) {
    if (!validate(values)) return;
    const shortages = await unwrapAs<StockShortage[]>(checkProductionOrderStockAction(values));
    if (!shortages) return;
    if (shortages.length > 0) {
      setStockWarning({ values, shortages });
      return;
    }
    await createOrders(values);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSubmitting) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Create production order")}</DialogTitle>
          <DialogDescription>
            {t("Each row creates a separate order on the selected line. If any row fails, no orders are created.")}{" "}
            {t("The active BOM is snapshotted so the planned material requirement does not change later.")}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={form.handleSubmit(submit)}>
          <FieldGroup>
            <Controller
              control={form.control}
              name="productionLine"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="batch-production-line">{t("Production line")}</FieldLabel>
                  <Select
                    name={field.name}
                    value={field.value}
                    onValueChange={(value) => {
                      if (value !== field.value) {
                        fields.forEach((_, index) => {
                          form.setValue(`orders.${index}.productId`, "", {
                            shouldDirty: true,
                          });
                          form.setValue(`orders.${index}.plannedQuantity`, "", {
                            shouldDirty: true,
                          });
                          form.clearErrors(`orders.${index}.productId`);
                          form.clearErrors(`orders.${index}.plannedQuantity`);
                        });
                      }
                      field.onChange(value);
                    }}
                    disabled={isSubmitting}
                  >
                    <SelectTrigger id="batch-production-line" className="w-full" ref={field.ref} onBlur={field.onBlur}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {SALE_PRODUCTION_LINE_NAMES.map((line) => (
                          <SelectItem key={line} value={line}>
                            {line}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
            {fields.map((row, index) => {
              const product = products.find((item) => item._id === orders[index]?.productId);
              const rowErrors = errors.orders?.[index];
              return (
                <FieldSet key={row.id} className="rounded-lg border p-3">
                  <FieldLegend variant="label">
                    {t("Production order")} {index + 1}
                  </FieldLegend>
                  <FieldGroup>
                    <Field data-invalid={!!rowErrors?.productId}>
                      <FieldLabel htmlFor={`batch-product-${row.id}`}>{t("Finished / semi-finished item")}</FieldLabel>
                      <ItemPicker
                        id={`batch-product-${row.id}`}
                        aria-invalid={!!rowErrors?.productId}
                        aria-describedby={rowErrors?.productId ? `batch-product-error-${row.id}` : undefined}
                        items={products}
                        value={orders[index]?.productId || null}
                        disabled={isSubmitting}
                        loading={productsLoading}
                        loadError={productsFailed}
                        onOpenChange={setProductPickerOpen}
                        onChange={(item) => {
                          form.setValue(`orders.${index}.productId`, item._id, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        }}
                      />
                      {rowErrors?.productId?.message ? (
                        <FieldError id={`batch-product-error-${row.id}`}>{t(rowErrors.productId.message)}</FieldError>
                      ) : null}
                    </Field>
                    <Field data-invalid={!!rowErrors?.plannedQuantity}>
                      <FieldLabel htmlFor={`batch-quantity-${row.id}`}>{t("Planned quantity")}</FieldLabel>
                      <div className="flex items-center gap-2">
                        <QtyInput
                          id={`batch-quantity-${row.id}`}
                          aria-invalid={!!rowErrors?.plannedQuantity}
                          aria-describedby={rowErrors?.plannedQuantity ? `batch-quantity-error-${row.id}` : undefined}
                          disabled={isSubmitting}
                          value={orders[index]?.plannedQuantity ?? ""}
                          onChange={(value) =>
                            form.setValue(`orders.${index}.plannedQuantity`, value, {
                              shouldDirty: true,
                              shouldValidate: true,
                            })
                          }
                        />
                        <span className="text-muted-foreground min-w-10 text-sm">{product?.unit}</span>
                        <Button
                          type="button"
                          variant="destructive"
                          size="icon-sm"
                          aria-label={`${t("Remove product")} ${index + 1}`}
                          disabled={fields.length === 1 || isSubmitting}
                          onClick={() => remove(index)}
                        >
                          <Trash2 data-icon="inline-start" />
                        </Button>
                      </div>
                      {rowErrors?.plannedQuantity?.message ? (
                        <FieldError id={`batch-quantity-error-${row.id}`}>
                          {t(rowErrors.plannedQuantity.message)}
                        </FieldError>
                      ) : null}
                    </Field>
                  </FieldGroup>
                </FieldSet>
              );
            })}
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={fields.length >= PRODUCTION_ORDER_BATCH_LIMIT || isSubmitting}
                onClick={() => append({ productId: "", plannedQuantity: "" })}
              >
                <Plus data-icon="inline-start" />
                {t("Add product")}
              </Button>
              <FieldDescription>{t("Up to 50 orders at a time.")}</FieldDescription>
            </div>
            <Field data-invalid={!!errors.note}>
              <FieldLabel htmlFor="batch-note">{t(fields.length > 1 ? "Common notes" : "Notes")}</FieldLabel>
              <Textarea id="batch-note" maxLength={1000} disabled={isSubmitting} {...form.register("note")} />
              {fields.length > 1 ? <FieldDescription>{t("Applied to every order.")}</FieldDescription> : null}
              {errors.note?.message ? <FieldError>{t(errors.note.message)}</FieldError> : null}
            </Field>
          </FieldGroup>
          <DialogFooter className="mt-5">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Spinner data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
              {t("Create production order")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      <ConfirmDialog
        open={stockWarning !== null}
        onOpenChange={(open) => !open && setStockWarning(null)}
        contentClassName="max-h-[90dvh] overflow-y-auto data-[size=default]:max-w-[calc(100%-2rem)] data-[size=default]:sm:max-w-2xl"
        title={t("Some production materials are not in stock")}
        description={
          stockWarning
            ? [
                t(
                  "The production orders can be created, but there is not enough stock to issue all planned materials.",
                ),
                ...stockWarning.shortages.map(
                  (shortage) =>
                    `• ${shortage.itemCode}: ${t("required")} ${formatQty(shortage.required)} ${shortage.unit}, ` +
                    `${t("available")} ${formatQty(shortage.available)} ${shortage.unit}, ` +
                    `${t("missing")} ${formatQty(shortage.missing)} ${shortage.unit}`,
                ),
              ].join("\n")
            : undefined
        }
        confirmLabel={t("Create anyway")}
        onConfirm={async () => {
          const pending = stockWarning;
          setStockWarning(null);
          if (pending) await createOrders(pending.values);
        }}
      />
    </Dialog>
  );
}

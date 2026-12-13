"use client";

import { useEffect } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrapAs } from "@/lib/wms/action-client";
import { isQuantityValidForUnit, SALE_PRODUCTION_LINE_NAMES } from "@/lib/wms/constants";
import { createProductionOrderAction } from "@/server/actions/production-orders";

import { ItemPicker } from "../../_components/wms/item-picker";
import { QtyInput } from "../../_components/wms/qty-input";
import { useItems } from "../../_components/wms/use-items";

const formSchema = z.object({
  productId: z.string().min(1, "Select a finished or semi-finished item."),
  plannedQuantity: z.string().min(1, "Enter the planned quantity."),
  productionLine: z.enum(SALE_PRODUCTION_LINE_NAMES, "Select production line"),
  note: z.string().max(1000),
});
type FormValues = z.infer<typeof formSchema>;

export function CreateProductionOrderDialog({
  open,
  onOpenChange,
  onCreated,
  mode = "create",
  productionLine,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
  mode?: "create" | "urgent";
  productionLine?: string;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const { items, loading } = useItems();
  const fixedProductionLine = SALE_PRODUCTION_LINE_NAMES.find((line) => line === productionLine);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      productId: "",
      plannedQuantity: "",
      productionLine: fixedProductionLine ?? SALE_PRODUCTION_LINE_NAMES[0],
      note: "",
    },
  });
  const productId = useWatch({ control: form.control, name: "productId" });
  const product = items.find((item) => item._id === productId);
  const products = items.filter((item) => item.isActive && item.type !== "MATERIAL");
  const { errors, isSubmitting } = form.formState;

  useEffect(() => {
    if (open) {
      form.setValue("productionLine", fixedProductionLine ?? SALE_PRODUCTION_LINE_NAMES[0], {
        shouldDirty: false,
        shouldValidate: true,
      });
    }
  }, [open, fixedProductionLine, form]);

  async function submit(values: FormValues) {
    if (mode === "urgent" && !fixedProductionLine) {
      toast.error(t("The current production line is invalid."));
      return;
    }
    if (!product || !isQuantityValidForUnit(values.plannedQuantity, product.unit)) {
      form.setError("plannedQuantity", { message: "Every line needs a valid quantity for its unit." });
      return;
    }
    const result = await unwrapAs<{ id: string }>(
      invalidateWmsAfter(
        createProductionOrderAction({
          productId: values.productId,
          plannedQuantity: values.plannedQuantity,
          productionLine: values.productionLine,
          note: values.note.trim() || undefined,
        }),
        queryClient,
      ),
    );
    if (!result) return;
    toast.success(t("Production order created."));
    form.reset();
    onOpenChange(false);
    onCreated(result.id);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{mode === "urgent" ? t("Change item urgently") : t("Create production order")}</DialogTitle>
          <DialogDescription>
            {mode === "urgent"
              ? t("Create a new production order for a replacement item on the current line.")
              : t("The active BOM is snapshotted so the planned material requirement does not change later.")}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={form.handleSubmit(submit)}>
          <FieldGroup>
            <Field data-invalid={!!errors.productId}>
              <FieldLabel>{t("Finished / semi-finished item")}</FieldLabel>
              <ItemPicker
                items={products}
                value={productId || null}
                disabled={loading}
                onChange={(item) => {
                  form.setValue("productId", item._id, { shouldDirty: true, shouldValidate: true });
                  if (mode === "urgent" && fixedProductionLine) {
                    form.setValue("productionLine", fixedProductionLine, { shouldDirty: true, shouldValidate: true });
                  } else {
                    const itemProductionLine = SALE_PRODUCTION_LINE_NAMES.find((line) => line === item.productionLine);
                    if (itemProductionLine) {
                      form.setValue("productionLine", itemProductionLine, {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    } else {
                      form.resetField("productionLine", { defaultValue: SALE_PRODUCTION_LINE_NAMES[0] });
                    }
                  }
                }}
              />
              {errors.productId?.message ? <FieldError>{t(errors.productId.message)}</FieldError> : null}
            </Field>
            <Field data-invalid={!!errors.plannedQuantity}>
              <FieldLabel htmlFor="production-planned-quantity">{t("Planned quantity")}</FieldLabel>
              <div className="flex items-center gap-2">
                <QtyInput
                  id="production-planned-quantity"
                  aria-invalid={!!errors.plannedQuantity}
                  value={form.watch("plannedQuantity")}
                  onChange={(value) => form.setValue("plannedQuantity", value, { shouldDirty: true })}
                />
                <span className="text-muted-foreground min-w-10 text-sm">{product?.unit}</span>
              </div>
              {errors.plannedQuantity?.message ? <FieldError>{t(errors.plannedQuantity.message)}</FieldError> : null}
            </Field>
            {mode === "create" ? (
              <Controller
                control={form.control}
                name="productionLine"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="production-line">{t("Production line")}</FieldLabel>
                    <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger
                        id="production-line"
                        className="w-full"
                        ref={field.ref}
                        onBlur={field.onBlur}
                        aria-invalid={fieldState.invalid}
                      >
                        <SelectValue placeholder={t("Select production line")} />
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
                    {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                  </Field>
                )}
              />
            ) : (
              <Field>
                <FieldLabel>{t("Production line")}</FieldLabel>
                <p className="text-sm font-medium">{productionLine}</p>
                <FieldDescription>
                  {t("The replacement item will stay on the current production line.")}
                </FieldDescription>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="production-note">{t("Notes")}</FieldLabel>
              <Textarea id="production-note" maxLength={1000} {...form.register("note")} />
              <FieldDescription>
                {t("Material quantities are planned from the BOM, but the actual quantity is confirmed on each issue.")}
              </FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter className="mt-5">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting || loading}>
              {isSubmitting ? <Spinner /> : <Plus data-icon="inline-start" />}
              {t("Create production order")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

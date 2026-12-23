"use client";

import { useEffect, useRef } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ItemPicker } from "@/app/(main)/dashboard/_components/wms/item-picker";
import { useItems } from "@/app/(main)/dashboard/_components/wms/use-items";
import { CalendarDatePicker } from "@/components/calendar-date-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrapAs } from "@/lib/wms/action-client";
import { ITEM_PRICE_CATEGORIES } from "@/lib/wms/constants";
import { formatPrice, parsePriceInput, todayYmd } from "@/lib/wms/format";
import { createItemPriceVersionAction } from "@/server/actions/item-prices";

const formSchema = z.object({
  itemId: z.string().min(1, "Select an item."),
  price: z.string().regex(/^\d+(\.\d{1,2})?$/, "Enter a price with up to 2 decimal places."),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select the effective date."),
  note: z.string().max(500),
});
type FormValues = z.infer<typeof formSchema>;

export function PriceVersionDialog({ itemId, onClose }: { itemId?: string; onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const priceInputRef = useRef<HTMLInputElement>(null);
  const { items, loading: itemsLoading } = useItems({ categories: [...ITEM_PRICE_CATEGORIES] });
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    mode: "onChange",
    defaultValues: {
      itemId: itemId ?? "",
      price: items.find((item) => item._id === itemId)?.price ?? "",
      effectiveFrom: todayYmd(),
      note: "",
    },
  });
  const { isSubmitting, isValid } = form.formState;

  useEffect(() => {
    if (!itemId) return;
    const item = items.find((candidate) => candidate._id === itemId);
    if (item) form.setValue("price", item.price ?? "", { shouldValidate: true });
  }, [form, itemId, items]);

  async function submit(values: FormValues) {
    const result = await unwrapAs<{ _id: string }>(
      invalidateWmsAfter(
        createItemPriceVersionAction({
          ...values,
          note: values.note.trim() || undefined,
        }),
        queryClient,
      ),
    );
    if (result) {
      toast.success(t("Price version added."));
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Add price version")}</DialogTitle>
          <DialogDescription>
            {t("Earlier versions remain available, and each report uses the version valid on its voucher date.")}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Controller
              control={form.control}
              name="itemId"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>{t("Item")}</FieldLabel>
                  <ItemPicker
                    items={items}
                    value={field.value || null}
                    disabled={isSubmitting || itemsLoading || Boolean(itemId)}
                    onChange={(item) => {
                      field.onChange(item._id);
                      form.setValue("price", item.price ?? "", { shouldDirty: true, shouldValidate: true });
                    }}
                  />
                  {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name="effectiveFrom"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="price-effective-from">{t("Effective from")}</FieldLabel>
                  <CalendarDatePicker
                    id="price-effective-from"
                    value={field.value}
                    onChange={field.onChange}
                    disabled={isSubmitting}
                  />
                  {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name="price"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="price-version-value">{t("Price (VND)")}</FieldLabel>
                  <Input
                    id="price-version-value"
                    ref={(element) => {
                      field.ref(element);
                      priceInputRef.current = element;
                    }}
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={100}
                    value={formatPrice(field.value)}
                    aria-invalid={fieldState.invalid}
                    onBlur={field.onBlur}
                    onChange={(event) => {
                      const input = event.currentTarget.value;
                      const caret = event.currentTarget.selectionStart ?? input.length;
                      const nextPrice = parsePriceInput(input);
                      const nextCaret = formatPrice(parsePriceInput(input.slice(0, caret))).length;
                      field.onChange(nextPrice);
                      requestAnimationFrame(() => priceInputRef.current?.setSelectionRange(nextCaret, nextCaret));
                    }}
                  />
                  {fieldState.error?.message ? <FieldError>{t(fieldState.error.message)}</FieldError> : null}
                </Field>
              )}
            />
            <Field>
              <FieldLabel htmlFor="price-version-note">{t("Notes")}</FieldLabel>
              <Textarea id="price-version-note" maxLength={500} {...form.register("note")} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting || !isValid}>
              {isSubmitting ? <Spinner /> : null}
              {t("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

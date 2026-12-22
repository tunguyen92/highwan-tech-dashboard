"use client";

import { useEffect } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { QtyInput } from "@/app/(main)/dashboard/_components/wms/qty-input";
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
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrapAs } from "@/lib/wms/action-client";
import { formatQty, todayYmd, ymdToDate } from "@/lib/wms/format";
import type { ProductionOrderDTO } from "@/lib/wms/types";
import {
  issueProductionMaterialsAction,
  receiveProductionOutputAction,
  returnProductionMaterialsAction,
} from "@/server/actions/production-orders";

type Operation = "ISSUE" | "RETURN" | "RECEIPT";

const formSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  quantity: z.string(),
  lines: z.array(z.object({ itemId: z.string(), quantity: z.string() })),
});
type FormValues = z.infer<typeof formSchema>;

const operationCopy: Record<Operation, { title: string; description: string; action: string; success: string }> = {
  ISSUE: {
    title: "Issue production materials",
    description: "Only the actual quantity entered below leaves stock and moves onto this order's production line.",
    action: "Confirm issue",
    success: "Materials issued to production.",
  },
  RETURN: {
    title: "Return materials to stock",
    description:
      "Return unused materials from the production line to available stock. The on-production-line balance cannot go below zero.",
    action: "Confirm return",
    success: "Materials returned to stock.",
  },
  RECEIPT: {
    title: "Receive production output",
    description:
      "The finished quantity is added to stock. Only the material quantities below are consumed from this order's production line.",
    action: "Confirm receipt",
    success: "Production output received.",
  },
};

function decimalOrZero(value: string) {
  try {
    return new Decimal(value || "0");
  } catch {
    return new Decimal(0);
  }
}

function initialLines(operation: Operation, order: ProductionOrderDTO, outputQuantity = "0") {
  if (operation === "ISSUE") {
    return order.materials.map((line) => ({
      itemId: line.itemId,
      quantity: Decimal.max(0, new Decimal(line.plannedQuantity).minus(line.issuedQuantity).plus(line.returnedQuantity))
        .toDecimalPlaces(10)
        .toString(),
    }));
  }
  if (operation === "RETURN") {
    return order.materials.map((line) => ({ itemId: line.itemId, quantity: line.wipQuantity }));
  }
  const output = decimalOrZero(outputQuantity);
  const planned = new Decimal(order.plannedQuantity);
  return order.materials.map((line) => ({
    itemId: line.itemId,
    quantity: planned.isZero()
      ? "0"
      : new Decimal(line.plannedQuantity).mul(output).div(planned).toDecimalPlaces(10, Decimal.ROUND_CEIL).toString(),
  }));
}

export function ProductionOperationDialog({
  operation,
  order,
  open,
  onOpenChange,
  onCompleted,
}: {
  operation: Operation;
  order: ProductionOrderDTO;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const copy = operationCopy[operation];
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      date: todayYmd(),
      quantity: operation === "RECEIPT" ? order.remainingQuantity : "",
      lines: initialLines(operation, order, operation === "RECEIPT" ? order.remainingQuantity : "0"),
    },
  });
  const { fields, replace } = useFieldArray({ control: form.control, name: "lines" });
  const lines = useWatch({ control: form.control, name: "lines" });
  const date = useWatch({ control: form.control, name: "date" });
  const quantity = useWatch({ control: form.control, name: "quantity" });
  const { isSubmitting } = form.formState;

  useEffect(() => {
    if (!open || operation !== "RECEIPT") return;
    replace(initialLines(operation, order, quantity));
  }, [open, operation, order, quantity, replace]);

  function validateQuantities(values: FormValues) {
    const positiveLines = values.lines.filter((line) => decimalOrZero(line.quantity).greaterThan(0));
    if (positiveLines.length === 0) {
      toast.error(t("Enter at least one positive material quantity."));
      return false;
    }
    if (operation === "RETURN") {
      const wipById = new Map(order.materials.map((line) => [line.itemId, new Decimal(line.wipQuantity)]));
      if (positiveLines.some((line) => decimalOrZero(line.quantity).greaterThan(wipById.get(line.itemId) ?? 0))) {
        toast.error(t("Returned quantity cannot exceed the current quantity on the production line."));
        return false;
      }
    }
    if (operation === "RECEIPT") {
      if (!decimalOrZero(values.quantity).greaterThan(0)) {
        toast.error(t("Enter the completed quantity."));
        return false;
      }
      const wipById = new Map(order.materials.map((line) => [line.itemId, new Decimal(line.wipQuantity)]));
      if (positiveLines.some((line) => decimalOrZero(line.quantity).greaterThan(wipById.get(line.itemId) ?? 0))) {
        toast.error(t("Consumed quantity cannot exceed the current quantity on the production line."));
        return false;
      }
    }
    return true;
  }

  async function submit(values: FormValues) {
    if (!validateQuantities(values)) return;
    const lines = values.lines.filter((line) => decimalOrZero(line.quantity).greaterThan(0));
    const voucherDate = ymdToDate(values.date).toISOString();
    const request =
      operation === "ISSUE"
        ? issueProductionMaterialsAction(order._id, { voucherDate, lines })
        : operation === "RETURN"
          ? returnProductionMaterialsAction(order._id, { voucherDate, lines })
          : receiveProductionOutputAction(order._id, {
              voucherDate,
              quantity: values.quantity,
              consumptions: lines,
            });
    const result = await unwrapAs<{ id: string }>(invalidateWmsAfter(request, queryClient));
    if (!result) return;
    toast.success(t(copy.success));
    onOpenChange(false);
    onCompleted();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t(copy.title)}</DialogTitle>
          <DialogDescription>{t(copy.description)}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={form.handleSubmit(submit)}>
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`production-${operation.toLowerCase()}-date`}>{t("Voucher date")}</FieldLabel>
                <CalendarDatePicker
                  id={`production-${operation.toLowerCase()}-date`}
                  value={date}
                  onChange={(value) => form.setValue("date", value, { shouldDirty: true })}
                />
              </Field>
              {operation === "RECEIPT" ? (
                <Field>
                  <FieldLabel htmlFor="production-completed-quantity">
                    {t("Completed quantity")} ({order.unit})
                  </FieldLabel>
                  <QtyInput
                    id="production-completed-quantity"
                    value={quantity}
                    onChange={(value) => form.setValue("quantity", value, { shouldDirty: true })}
                  />
                  <p className="text-muted-foreground text-xs">
                    {t("Remaining")}: {formatQty(order.remainingQuantity)} {order.unit}
                  </p>
                </Field>
              ) : null}
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <Table className="min-w-2xl">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Material")}</TableHead>
                    <TableHead>{t("Planned")}</TableHead>
                    <TableHead>{t("On the production line")}</TableHead>
                    <TableHead className="w-40 text-right">
                      {operation === "ISSUE"
                        ? t("Issue quantity")
                        : operation === "RETURN"
                          ? t("Return quantity")
                          : t("Consumed quantity")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fields.map((field, index) => {
                    const material = order.materials.find((line) => line.itemId === field.itemId);
                    if (!material) return null;
                    return (
                      <TableRow key={field.id}>
                        <TableCell>
                          <div className="font-medium">{material.itemCode}</div>
                          <div className="text-muted-foreground text-xs">{material.itemName}</div>
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {formatQty(material.plannedQuantity)} {material.unit}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {formatQty(material.wipQuantity)} {material.unit}
                        </TableCell>
                        <TableCell className="text-right">
                          <QtyInput
                            aria-label={t("Quantity for {item}", { item: material.itemCode })}
                            value={lines?.[index]?.quantity ?? ""}
                            onChange={(value) => form.setValue(`lines.${index}.quantity`, value, { shouldDirty: true })}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
          <DialogFooter className="mt-5">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Spinner /> : null}
              {t(copy.action)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

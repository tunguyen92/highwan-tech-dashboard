"use client";

import { ClipboardPaste, Plus, Trash2 } from "lucide-react";
import { type UseFormReturn, useWatch } from "react-hook-form";

import { ItemPicker } from "@/app/(main)/dashboard/_components/wms/item-picker";
import { QtyInput } from "@/app/(main)/dashboard/_components/wms/qty-input";
import { CalendarDatePicker } from "@/components/calendar-date-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import {
  VOUCHER_ISSUE_REASON_LABEL,
  VOUCHER_TYPE_LABEL,
  type VoucherIssueReason,
  type VoucherType,
} from "@/lib/wms/constants";
import { formatQty } from "@/lib/wms/format";
import type { ItemDTO } from "@/lib/wms/types";

import { issueReasonValues, type VoucherDocumentFormValues } from "./goods-issue-types";
import { formatVoucherRemark, type VoucherDocumentLine } from "./voucher-paper";
import { VoucherRemarkInput } from "./voucher-remark-input";

export function GoodsIssueDetails({
  form,
  fields,
  lines,
  pickerItems,
  itemById,
  types,
  editable,
  itemsLoading,
  total,
  onAddLine,
  onOpenPaste,
  onPatchLine,
  onRemoveLine,
  onTypeChange,
}: {
  form: UseFormReturn<VoucherDocumentFormValues>;
  fields: { id: string }[];
  lines: VoucherDocumentFormValues["lines"];
  pickerItems: ItemDTO[];
  itemById: ReadonlyMap<string, ItemDTO>;
  types: VoucherType[];
  editable: boolean;
  itemsLoading: boolean;
  total: string;
  onAddLine: () => void;
  onOpenPaste: () => void;
  onPatchLine: (key: number, patch: Partial<VoucherDocumentLine>) => void;
  onRemoveLine: (index: number) => void;
  onTypeChange: (type: VoucherType) => void;
}) {
  const t = useT();
  const type = useWatch({ control: form.control, name: "type" });
  const date = useWatch({ control: form.control, name: "date" });
  const issueReason = useWatch({ control: form.control, name: "issueReason" });

  return (
    <Card className="gap-0">
      <CardHeader>
        <CardTitle>{t("Voucher details")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="voucher-type">{t("Voucher type")}</FieldLabel>
            <Select
              value={type}
              onValueChange={(value) => onTypeChange(value as VoucherType)}
              disabled={!editable || itemsLoading}
            >
              <SelectTrigger id="voucher-type">
                <SelectValue>{t(VOUCHER_TYPE_LABEL[type])}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {types.map((voucherType) => (
                    <SelectItem key={voucherType} value={voucherType}>
                      {t(VOUCHER_TYPE_LABEL[voucherType])}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="voucher-date">{t("Voucher date")}</FieldLabel>
            <CalendarDatePicker
              id="voucher-date"
              value={date}
              onChange={(value) => form.setValue("date", value, { shouldDirty: true })}
              disabled={!editable}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="voucher-document-number">{t("Voucher no.")}</FieldLabel>
            <Input
              id="voucher-document-number"
              maxLength={100}
              disabled={!editable}
              placeholder="BD27/08-225"
              {...form.register("documentNumber")}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="voucher-batch-note">{t("Batch note")}</FieldLabel>
            <Input id="voucher-batch-note" maxLength={200} disabled={!editable} {...form.register("batchNote")} />
          </Field>
          <Field>
            <FieldLabel htmlFor="voucher-issue-reason">{t("Issue reason")}</FieldLabel>
            <Select
              value={issueReason}
              onValueChange={(value) =>
                form.setValue("issueReason", value as VoucherIssueReason, { shouldDirty: true })
              }
              disabled={!editable}
            >
              <SelectTrigger id="voucher-issue-reason" className="w-full">
                <SelectValue>{t(VOUCHER_ISSUE_REASON_LABEL[issueReason])}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {issueReasonValues.map((reason) => (
                    <SelectItem key={reason} value={reason}>
                      {t(VOUCHER_ISSUE_REASON_LABEL[reason])}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>

        {editable ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={itemsLoading} onClick={onAddLine}>
              <Plus data-icon="inline-start" />
              {t("Add line")}
            </Button>
            <Button type="button" variant="outline" disabled={itemsLoading} onClick={onOpenPaste}>
              <ClipboardPaste data-icon="inline-start" />
              {t("Paste from Excel")}
            </Button>
          </div>
        ) : null}

        <div className="overflow-x-auto rounded-lg border">
          <Table className="min-w-170">
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">{t("No.")}</TableHead>
                <TableHead className="min-w-60">{t("Items")}</TableHead>
                <TableHead className="w-20">{t("UoM")}</TableHead>
                <TableHead className="w-32 text-right">{t("Quantity")}</TableHead>
                <TableHead className="min-w-48">{t("Remark")}</TableHead>
                {editable ? <TableHead className="w-12" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {fields.map((field, index) => {
                const line = lines[index];
                if (!line) return null;
                const item = line.itemId ? itemById.get(line.itemId) : undefined;
                return (
                  <TableRow key={field.id}>
                    <TableCell className="text-muted-foreground tabular-nums">{index + 1}</TableCell>
                    <TableCell>
                      {editable ? (
                        <ItemPicker
                          items={pickerItems}
                          value={line.itemId}
                          disabled={itemsLoading}
                          excludeIds={lines
                            .filter(
                              (other): other is VoucherDocumentLine & { itemId: string } =>
                                other.key !== line.key && Boolean(other.itemId),
                            )
                            .map((other) => other.itemId)}
                          onChange={(picked) => onPatchLine(line.key, { itemId: picked._id })}
                        />
                      ) : (
                        <span>{item ? `${item.code} · ${item.name}${item.spec ? ` · ${item.spec}` : ""}` : ""}</span>
                      )}
                    </TableCell>
                    <TableCell>{item?.unit}</TableCell>
                    <TableCell className="text-right">
                      {editable ? (
                        <QtyInput value={line.quantity} onChange={(quantity) => onPatchLine(line.key, { quantity })} />
                      ) : (
                        <span className="tabular-nums">{formatQty(line.quantity)}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {editable ? (
                        <VoucherRemarkInput
                          index={index}
                          text={line.remarkText}
                          unit={line.remarkUnit}
                          onTextChange={(remarkText) => onPatchLine(line.key, { remarkText })}
                          onUnitChange={(remarkUnit) => onPatchLine(line.key, { remarkUnit })}
                        />
                      ) : (
                        formatVoucherRemark(line)
                      )}
                    </TableCell>
                    {editable ? (
                      <TableCell>
                        <Button
                          type="button"
                          variant="destructive"
                          size="icon-sm"
                          aria-label={t("Delete line")}
                          onClick={() => onRemoveLine(index)}
                        >
                          <Trash2 />
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
              {lines.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={editable ? 6 : 5} className="text-muted-foreground h-20 text-center">
                    {t("No lines yet.")}
                  </TableCell>
                </TableRow>
              ) : null}
              {lines.length > 0 ? (
                <TableRow className="font-semibold">
                  <TableCell colSpan={3}>{t("TOTAL")}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(total)}</TableCell>
                  <TableCell colSpan={editable ? 2 : 1} />
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

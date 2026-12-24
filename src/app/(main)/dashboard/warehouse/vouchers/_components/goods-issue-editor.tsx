"use client";

import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { ArrowLeft, Save } from "lucide-react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmDialog } from "@/app/(main)/dashboard/_components/wms/confirm-dialogs";
import { type PastedRow, PasteLinesDialog } from "@/app/(main)/dashboard/_components/wms/paste-lines-dialog";
import { VoucherStatusBadge } from "@/app/(main)/dashboard/_components/wms/status-badges";
import { useItems } from "@/app/(main)/dashboard/_components/wms/use-items";
import { useCan } from "@/app/(main)/dashboard/_components/wms/user-context";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrapAs } from "@/lib/wms/action-client";
import {
  DEFAULT_VOUCHER_ISSUE_REASON,
  isQuantityValidForUnit,
  itemMatchesProductionLine,
  saleProductionLineFromVoucherNo,
  VOUCHER_RULES,
  type VoucherType,
  voucherAllowsItem,
} from "@/lib/wms/constants";
import { todayYmd, toYmd, ymdToDate } from "@/lib/wms/format";
import type { VoucherDTO } from "@/lib/wms/types";
import { useLoad } from "@/lib/wms/use-load";
import { confirmVoucherAction, getVoucherAction, saveDraftAction } from "@/server/actions/vouchers";

import { GoodsIssueDetails } from "./goods-issue-details";
import { GoodsIssuePreview } from "./goods-issue-preview";
import { type VoucherDocumentFormValues, voucherDocumentFormSchema } from "./goods-issue-types";
import { getVoucherRemarkText, type VoucherDocumentLine } from "./voucher-paper";

export function GoodsIssueEditor({ voucherId }: { voucherId: string | null }) {
  const direction = "OUT";
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const canWrite = useCan("voucher:write");
  const canConfirm = useCan("voucher:confirm");
  const { items, loading: itemsLoading } = useItems();
  const nextKey = useRef(1);
  const [currentId, setCurrentId] = useState(voucherId);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const form = useForm<VoucherDocumentFormValues>({
    resolver: zodResolver(voucherDocumentFormSchema),
    defaultValues: {
      type: "EXPORT_PRODUCT",
      date: todayYmd(),
      documentNumber: "",
      batchNote: "",
      issueReason: DEFAULT_VOUCHER_ISSUE_REASON,
      lines: [],
    },
  });
  const { append, fields, remove, replace } = useFieldArray({ control: form.control, name: "lines" });
  const type = useWatch({ control: form.control, name: "type" });
  const date = useWatch({ control: form.control, name: "date" });
  const documentNumber = useWatch({ control: form.control, name: "documentNumber" });
  const issueReason = useWatch({ control: form.control, name: "issueReason" });
  const lines = useWatch({ control: form.control, name: "lines" }) ?? [];
  const { isSubmitting: busy } = form.formState;
  const { reset } = form;

  const {
    data: loaded,
    loading,
    reload,
  } = useLoad(
    () => (currentId ? unwrapAs<VoucherDTO>(getVoucherAction(currentId)) : Promise.resolve(null)),
    [currentId],
  );

  useEffect(() => {
    if (!loaded || loaded.direction !== direction) return;
    reset({
      type: loaded.type,
      date: toYmd(loaded.voucherDate),
      documentNumber: loaded.documentNumber ?? "",
      batchNote: loaded.batchNote ?? "",
      issueReason: loaded.issueReason ?? DEFAULT_VOUCHER_ISSUE_REASON,
      lines: loaded.lines.map((line) => ({
        key: nextKey.current++,
        itemId: line.itemId,
        quantity: line.quantity,
        remarkText: getVoucherRemarkText(line),
        remarkUnit: line.remarkUnit ?? "",
        note: line.note ?? "",
      })),
    });
  }, [loaded, reset]);

  const itemById = new Map(items.map((item) => [item._id, item]));
  const productionLine = type === "EXPORT_PRODUCT" ? saleProductionLineFromVoucherNo(documentNumber) : null;
  const selectedItemIds = new Set(lines.flatMap((line) => (line.itemId ? [line.itemId] : [])));
  const types = (Object.keys(VOUCHER_RULES) as VoucherType[]).filter(
    (voucherType) =>
      VOUCHER_RULES[voucherType].direction === direction &&
      (voucherType !== "EXPORT_PROCESSING" || loaded?.type === voucherType),
  );
  const pickerItems = items.filter(
    (item) =>
      item.isStocked &&
      voucherAllowsItem(item, type) &&
      (!productionLine ||
        selectedItemIds.has(item._id) ||
        itemMatchesProductionLine(item.productionLine, productionLine)),
  );
  const status = loaded?.direction === direction ? loaded.status : "DRAFT";
  const editable = canWrite && status === "DRAFT" && (!currentId || loaded?.direction === direction);
  const paperLines = lines.map((line) => ({
    item: line.itemId ? itemById.get(line.itemId) : undefined,
    quantity: line.quantity,
    remarkText: line.remarkText,
    remarkUnit: line.remarkUnit,
    note: line.note,
  }));
  const total = sumQuantities(lines, itemById);
  const listUrl = "/dashboard/warehouse/vouchers/export";

  useEffect(() => {
    if (!productionLine || currentId) return;
    const itemsById = new Map(items.map((item) => [item._id, item]));
    let cleared = false;
    form.getValues("lines").forEach((line, index) => {
      const item = line.itemId ? itemsById.get(line.itemId) : undefined;
      if (item && !itemMatchesProductionLine(item.productionLine, productionLine)) {
        form.setValue(`lines.${index}.itemId`, null, { shouldDirty: true });
        form.setValue(`lines.${index}.quantity`, "", { shouldDirty: true });
        cleared = true;
      }
    });
    if (cleared) toast.info(t("Items not on the selected production line were cleared."));
  }, [currentId, form, items, productionLine, t]);

  function patchLine(key: number, patch: Partial<VoucherDocumentLine>) {
    const index = form.getValues("lines").findIndex((line) => line.key === key);
    if (index < 0) return;
    const options = { shouldDirty: true };
    if (patch.itemId !== undefined) form.setValue(`lines.${index}.itemId`, patch.itemId, options);
    if (patch.quantity !== undefined) form.setValue(`lines.${index}.quantity`, patch.quantity, options);
    if (patch.remarkText !== undefined) form.setValue(`lines.${index}.remarkText`, patch.remarkText, options);
    if (patch.remarkUnit !== undefined) form.setValue(`lines.${index}.remarkUnit`, patch.remarkUnit, options);
    if (patch.note !== undefined) form.setValue(`lines.${index}.note`, patch.note, options);
  }

  function addPasted(rows: PastedRow[]) {
    let next = form.getValues("lines");
    for (const { item, quantity } of rows) {
      if (next.some((line) => line.itemId === item._id)) {
        next = next.map((line) =>
          line.itemId === item._id
            ? { ...line, quantity: new Decimal(line.quantity || "0").plus(quantity).toString() }
            : line,
        );
      } else {
        next = [
          ...next,
          {
            key: nextKey.current++,
            itemId: item._id,
            quantity,
            remarkText: "",
            remarkUnit: "",
            note: "",
          },
        ];
      }
    }
    replace(next);
  }

  function changeType(next: VoucherType) {
    const current = form.getValues("lines");
    const kept = current.filter((line) => {
      if (!line.itemId) return true;
      const item = itemById.get(line.itemId);
      return Boolean(item && voucherAllowsItem(item, next));
    });
    if (kept.length !== current.length) {
      toast.info(t("Lines that do not fit the new voucher type were removed."));
      replace(kept);
    }
    form.setValue("type", next, { shouldDirty: true });
  }

  async function saveDraft(values: VoucherDocumentFormValues): Promise<string | null> {
    const filled = values.lines.filter((line): line is VoucherDocumentLine & { itemId: string } =>
      Boolean(line.itemId),
    );
    if (filled.length === 0) {
      toast.error(t("The voucher needs at least one line with an item."));
      return null;
    }
    if (
      filled.some((line) => {
        const item = itemById.get(line.itemId);
        return !(Number(line.quantity) > 0) || !item || !isQuantityValidForUnit(line.quantity, item.unit);
      })
    ) {
      toast.error(t("Every line needs a valid quantity for its unit."));
      return null;
    }

    const result = await unwrapAs<{ id: string }>(
      invalidateWmsAfter(
        saveDraftAction(currentId, {
          type: values.type,
          voucherDate: ymdToDate(values.date).toISOString(),
          documentNumber: values.documentNumber.trim() || undefined,
          batchNote: values.batchNote.trim() || undefined,
          issueReason: values.issueReason,
          lines: filled.map((line) => ({
            itemId: line.itemId,
            quantity: line.quantity,
            remarkText: line.remarkText.trim(),
            remarkUnit: line.remarkUnit || undefined,
            note: line.note.trim() || undefined,
          })),
        }),
        queryClient,
      ),
    );
    if (!result) return null;

    setCurrentId(result.id);
    router.replace(`${listUrl}/new?id=${encodeURIComponent(result.id)}`);
    return result.id;
  }

  async function handleSave() {
    await form.handleSubmit(
      async (values) => {
        if (await saveDraft(values)) {
          toast.success(t("Draft voucher saved."));
          reload();
        }
      },
      () => toast.error(t("Please check the voucher fields.")),
    )();
  }

  async function handleConfirm() {
    await form.handleSubmit(
      async (values) => {
        const id = await saveDraft(values);
        if (!id) {
          setConfirmOpen(false);
          return;
        }

        const result = await unwrapAs<{ id: string; voucherNo: string }>(
          invalidateWmsAfter(confirmVoucherAction(id), queryClient),
        );
        setConfirmOpen(false);
        if (result) {
          toast.success(t("Voucher {voucherNo} confirmed. Stock has been updated.", { voucherNo: result.voucherNo }));
          reload();
        }
      },
      () => {
        setConfirmOpen(false);
        toast.error(t("Please check the voucher fields."));
      },
    )();
  }

  function printDocument() {
    window.print();
  }

  async function downloadXlsx() {
    try {
      const { createVoucherIssueWorkbook } = await import("./voucher-issue-excel");
      const workbook = createVoucherIssueWorkbook({
        documentNumber: documentNumber || loaded?.voucherNo || "",
        date,
        issueReason,
        lines: paperLines,
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([new Uint8Array(buffer)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const safeNumber = (documentNumber || date).replace(/[<>:"/\\|?*\p{Cc}]/gu, "-");
      link.download = `${direction === "OUT" ? "delivery-note" : "goods-receipt"}-${safeNumber}.xlsx`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error("[voucher xlsx export]", error);
      toast.error(t("Unable to create the Excel file."));
    }
  }

  if (currentId && !loading && !loaded) {
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-destructive text-sm">
          {t("Unable to load this voucher.")}
        </p>
        <Button type="button" variant="outline" className="w-fit" onClick={() => router.push(listUrl)}>
          <ArrowLeft data-icon="inline-start" />
          {t("Back to vouchers")}
        </Button>
      </div>
    );
  }

  if (loaded && loaded.direction !== direction) {
    return (
      <p role="alert" className="text-destructive text-sm">
        {t("This voucher belongs to the other voucher list.")}
      </p>
    );
  }

  return (
    <>
      {currentId && loading && !loaded ? <p className="text-muted-foreground text-sm">{t("Loading...")}</p> : null}
      <div className="no-print flex flex-col gap-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("Back to vouchers")}
              onClick={() => router.push(listUrl)}
            >
              <ArrowLeft />
            </Button>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl leading-none font-medium tracking-tight">
                  {direction === "OUT" ? t("Create goods issue") : t("Create goods receipt")}
                </h1>
                {loaded ? <VoucherStatusBadge status={loaded.status} /> : null}
              </div>
              <p className="text-muted-foreground text-sm">
                {t(
                  "Enter the document number, date, and item lines. Review the document before printing or exporting.",
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {editable ? (
              <Button type="button" disabled={busy} onClick={() => void handleSave()}>
                <Save data-icon="inline-start" />
                {t("Save draft")}
              </Button>
            ) : null}
            {editable && canConfirm ? (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmOpen(true)}>
                {t("Confirm")}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <GoodsIssueDetails
            form={form}
            fields={fields}
            lines={lines}
            pickerItems={pickerItems}
            itemById={itemById}
            types={types}
            editable={editable}
            itemsLoading={itemsLoading}
            total={total}
            onAddLine={() =>
              append({
                key: nextKey.current++,
                itemId: null,
                quantity: "",
                remarkText: "",
                remarkUnit: "",
                note: "",
              })
            }
            onOpenPaste={() => setPasteOpen(true)}
            onPatchLine={patchLine}
            onRemoveLine={remove}
            onTypeChange={changeType}
          />
          <GoodsIssuePreview
            documentNumber={documentNumber || loaded?.voucherNo || ""}
            date={date}
            issueReason={issueReason}
            lines={paperLines}
            onPrint={printDocument}
            onDownload={() => void downloadXlsx()}
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("Confirm the voucher and post to the stock ledger?")}
        description={t(
          "Stock is deducted only for the issued items and issuing more than the stock is not allowed. A confirmed voucher cannot be edited; if it is wrong you can only cancel it.",
        )}
        confirmLabel={t("Confirm")}
        onConfirm={handleConfirm}
      />
      <PasteLinesDialog open={pasteOpen} onOpenChange={setPasteOpen} items={pickerItems} onApply={addPasted} />
    </>
  );
}

function sumQuantities(lines: VoucherDocumentLine[], itemById: ReadonlyMap<string, { unit: string }>) {
  const units = new Set(
    lines.flatMap((line) => (line.itemId ? [itemById.get(line.itemId)?.unit].filter((unit) => unit) : [])),
  );
  if (units.size > 1) return "";
  return lines
    .reduce((sum, line) => {
      if (!/^\d+(\.\d*)?$/.test(line.quantity)) return sum;
      return sum.plus(line.quantity);
    }, new Decimal(0))
    .toString();
}

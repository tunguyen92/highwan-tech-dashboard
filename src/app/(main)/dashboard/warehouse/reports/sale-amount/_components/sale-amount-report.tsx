"use client";

import { type FormEvent, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { PageCard, tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { EmptyRow, LoadingRows } from "@/app/(main)/dashboard/_components/wms/table-states";
import { useCachedLoad } from "@/app/(main)/dashboard/_components/wms/use-cached-load";
import { useCan } from "@/app/(main)/dashboard/_components/wms/user-context";
import { CalendarDatePicker } from "@/components/calendar-date-picker";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrap, unwrapAs } from "@/lib/wms/action-client";
import { SALE_PRODUCTION_LINES, type SaleProductionLine } from "@/lib/wms/constants";
import { currentPeriod, formatDate, formatPrice, formatQty, parsePriceInput, todayYmd } from "@/lib/wms/format";
import { getSaleAmountTotals, SALE_VAT_RATES, type SaleVatRate } from "@/lib/wms/sale-amount";
import type { SaleAmountReport as SaleAmountReportData } from "@/lib/wms/types";
import { createItemPriceVersionAction } from "@/server/actions/item-prices";
import { saleAmountAction, saleAmountExportAction } from "@/server/actions/reports";

const pricePattern = /^\d+(\.\d{1,2})?$/;

function SalePriceEditor({
  itemId,
  code,
  price,
  reload,
}: {
  itemId: string;
  code: string;
  price: string | null;
  reload: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(price ?? "");
  const [effectiveFrom, setEffectiveFrom] = useState(todayYmd());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inputId = `sale-price-${itemId}`;

  function changeOpen(nextOpen: boolean) {
    if (nextOpen) {
      setValue(price ?? "");
      setEffectiveFrom(todayYmd());
      setError("");
    }
    setOpen(nextOpen);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pricePattern.test(value)) {
      setError(t("Enter a price with up to 2 decimal places."));
      return;
    }

    setSaving(true);
    const result = await unwrap(
      invalidateWmsAfter(createItemPriceVersionAction({ itemId, price: value, effectiveFrom }), queryClient),
    );
    setSaving(false);
    if (result === null) return;

    toast.success(t("Price version added."));
    setOpen(false);
    reload();
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="-mr-2 tabular-nums"
          aria-label={t("Edit price for {code}", { code })}
        >
          <Pencil data-icon="inline-start" />
          {price === null ? "-" : formatPrice(price)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <PopoverHeader>
          <PopoverTitle>{t("Edit price for {code}", { code })}</PopoverTitle>
          <PopoverDescription>{t("Update the item catalog price used by this report.")}</PopoverDescription>
        </PopoverHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <FieldGroup>
            <Field data-invalid={Boolean(error)}>
              <FieldLabel htmlFor={inputId}>{t("Price (VND)")}</FieldLabel>
              <Input
                id={inputId}
                ref={inputRef}
                inputMode="decimal"
                autoComplete="off"
                maxLength={100}
                value={formatPrice(value)}
                aria-invalid={Boolean(error)}
                onChange={(event) => {
                  const input = event.currentTarget.value;
                  const caret = event.currentTarget.selectionStart ?? input.length;
                  const nextPrice = parsePriceInput(input);
                  const nextCaret = formatPrice(parsePriceInput(input.slice(0, caret))).length;
                  setValue(nextPrice);
                  setError("");
                  requestAnimationFrame(() => inputRef.current?.setSelectionRange(nextCaret, nextCaret));
                }}
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${inputId}-effective`}>{t("Effective from")}</FieldLabel>
              <CalendarDatePicker
                id={`${inputId}-effective`}
                value={effectiveFrom}
                onChange={setEffectiveFrom}
                disabled={saving}
              />
            </Field>
          </FieldGroup>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)} disabled={saving}>
              {t("Cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <Spinner data-icon="inline-start" /> : null}
              {t("Save")}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function SaleAmountTable({
  data,
  loading,
  reload,
  vatRate,
  onVatRateChange,
}: {
  data: SaleAmountReportData | null;
  loading: boolean;
  reload: () => void;
  vatRate: SaleVatRate;
  onVatRateChange: (vatRate: SaleVatRate) => void;
}) {
  const t = useT();
  const canWriteItems = useCan("item:write");
  const canReadPrice = useCan("item:price:read");
  const canEditPrice = canWriteItems && canReadPrice;
  const deliveries = data?.deliveries ?? [];
  const columns = 6 + deliveries.length;
  const headerRowSpan = deliveries.length > 0 ? 3 : 1;
  const totals = data ? getSaleAmountTotals(data, vatRate) : null;

  return (
    <Table className={tableClass}>
      <TableHeader className="[&_tr]:border-t">
        <TableRow>
          <TableHead rowSpan={headerRowSpan}>{t("Code")}</TableHead>
          <TableHead rowSpan={headerRowSpan}>{t("Part name")}</TableHead>
          <TableHead rowSpan={headerRowSpan}>{t("Spec")}</TableHead>
          {deliveries.length > 0 ? (
            <TableHead colSpan={deliveries.length} className="text-center">
              {t("Delivery")}
            </TableHead>
          ) : null}
          <TableHead rowSpan={headerRowSpan} className="text-right">
            {t("Total quantity")}
          </TableHead>
          <TableHead rowSpan={headerRowSpan} className="text-right">
            {t("Price (VND)")}
          </TableHead>
          <TableHead rowSpan={headerRowSpan} className="text-right">
            {t("Amount (VND)")}
          </TableHead>
        </TableRow>
        {deliveries.length > 0 ? (
          <TableRow>
            {deliveries.map((delivery) => (
              <TableHead key={delivery.id} className="text-right">
                {delivery.number}
              </TableHead>
            ))}
          </TableRow>
        ) : null}
        {deliveries.length > 0 ? (
          <TableRow>
            {deliveries.map((delivery) => (
              <TableHead key={delivery.id} className="text-muted-foreground text-right">
                {formatDate(delivery.date)}
              </TableHead>
            ))}
          </TableRow>
        ) : null}
      </TableHeader>
      <TableBody>
        {loading ? <LoadingRows columns={columns} /> : null}
        {!loading && !data ? (
          <TableRow>
            <TableCell colSpan={columns} className="text-center">
              <span>{t("Could not load the report.")} </span>
              <Button variant="link" onClick={reload}>
                {t("Try again")}
              </Button>
            </TableCell>
          </TableRow>
        ) : null}
        {!loading && data && data.rows.length === 0 ? (
          <EmptyRow columns={columns} text={t("No finished products were issued in this period.")} />
        ) : null}
        {!loading &&
          data?.rows.map((row) => (
            <TableRow key={row.rowKey}>
              <TableCell className="font-medium">{row.code}</TableCell>
              <TableCell>{row.name}</TableCell>
              <TableCell>{row.spec || "-"}</TableCell>
              {deliveries.map((delivery) => (
                <TableCell key={delivery.id} className="text-right tabular-nums">
                  {row.quantities[delivery.id] ? formatQty(row.quantities[delivery.id]) : "-"}
                </TableCell>
              ))}
              <TableCell className="text-right font-medium tabular-nums">{formatQty(row.totalQuantity)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {canEditPrice ? (
                  <SalePriceEditor itemId={row.itemId} code={row.code} price={row.price} reload={reload} />
                ) : (
                  formatPrice(row.price) || "-"
                )}
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {row.amount === null ? "-" : formatPrice(row.amount)}
              </TableCell>
            </TableRow>
          ))}
        {!loading && data && data.rows.length > 0 && totals ? (
          <>
            <TableRow className="bg-muted/50 font-semibold">
              <TableCell colSpan={3}>TOTAL</TableCell>
              {deliveries.map((delivery) => (
                <TableCell key={delivery.id} className="text-right tabular-nums">
                  {formatQty(totals.quantities[delivery.id])}
                </TableCell>
              ))}
              <TableCell className="text-right tabular-nums">{formatQty(totals.totalQuantity)}</TableCell>
              <TableCell />
              <TableCell className="text-right tabular-nums">{formatPrice(totals.subTotal)}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell colSpan={3} className="font-semibold">
                VAT
              </TableCell>
              {deliveries.map((delivery) => (
                <TableCell key={delivery.id} />
              ))}
              <TableCell />
              <TableCell>
                <Select
                  value={String(vatRate)}
                  onValueChange={(value) => onVatRateChange(Number(value) as SaleVatRate)}
                >
                  <SelectTrigger size="sm" className="w-24" aria-label="VAT">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {SALE_VAT_RATES.map((rate) => (
                        <SelectItem key={rate} value={String(rate)}>
                          {rate}%
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatPrice(totals.vat)}</TableCell>
            </TableRow>
            <TableRow className="bg-muted font-semibold">
              <TableCell colSpan={columns - 1}>G. TOTAL</TableCell>
              <TableCell className="text-right tabular-nums">{formatPrice(totals.grandTotal)}</TableCell>
            </TableRow>
          </>
        ) : null}
      </TableBody>
    </Table>
  );
}

export function SaleAmountReport() {
  const t = useT();
  const [period, setPeriod] = useState(currentPeriod());
  const [vatRate, setVatRate] = useState<SaleVatRate>(0);
  const [exporting, setExporting] = useState(false);

  const { data, loading, refreshing, reload } = useCachedLoad(
    "sale-amount-report",
    "report",
    () => unwrap<Record<SaleProductionLine, SaleAmountReportData>>(saleAmountAction({ period })),
    [period],
  );

  async function exportExcel() {
    setExporting(true);
    try {
      const exportData = await unwrapAs<{
        reports: Record<SaleProductionLine, SaleAmountReportData>;
        documentNumber: string;
      }>(saleAmountExportAction({ period }));
      if (exportData) {
        const { downloadSaleAmountExcel } = await import("./sale-amount-excel");
        await downloadSaleAmountExcel(exportData.reports, period, vatRate, exportData.documentNumber);
      }
    } catch (error) {
      console.error("[sale amount xlsx export]", error);
      toast.error(t("Unable to create the Excel file."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageCard
      title={t("Sale Amount")}
      description={t("Confirmed sale vouchers grouped by production line and delivery date.")}
      actions={
        <>
          <Button variant="outline" size="sm" onClick={reload} disabled={refreshing}>
            <RefreshCw data-icon="inline-start" /> {t("Refresh")}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={exporting} onClick={() => void exportExcel()}>
            {exporting ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
            {t("Download Excel")}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-3 px-4">
        <Field className="w-40">
          <FieldLabel htmlFor="sale-period">{t("Month")}</FieldLabel>
          <CalendarDatePicker id="sale-period" type="month" value={period} max={currentPeriod()} onChange={setPeriod} />
        </Field>
      </div>

      <Tabs defaultValue={SALE_PRODUCTION_LINES[0].name} className="min-w-0 gap-0 px-4">
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">{t("Production line")}</span>
          <div className="min-w-0 overflow-x-auto pb-1">
            <TabsList aria-label={t("Production line")} className="h-10 min-w-full justify-start gap-1 p-1 sm:min-w-0">
              {SALE_PRODUCTION_LINES.map((line) => (
                <TabsTrigger key={line.name} value={line.name} className="h-full flex-none px-4">
                  {line.name}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </div>
        {SALE_PRODUCTION_LINES.map((line) => (
          <TabsContent key={line.name} value={line.name} className="pt-4">
            <SaleAmountTable
              data={data?.[line.name] ?? null}
              loading={loading}
              reload={reload}
              vatRate={vatRate}
              onVatRateChange={setVatRate}
            />
          </TabsContent>
        ))}
      </Tabs>

      <p className="text-muted-foreground px-4 text-xs">
        {t(
          "Only confirmed sale vouchers with a recognized production-line prefix in the voucher number are included. Prices and item details use the current catalog; missing prices are shown as a dash.",
        )}
      </p>
    </PageCard>
  );
}

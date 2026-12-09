"use client";

import { useState } from "react";

import { Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { CalendarDatePicker } from "@/components/calendar-date-picker";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { unwrap, unwrapAs } from "@/lib/wms/action-client";
import { SALE_PRODUCTION_LINES, type SaleProductionLine } from "@/lib/wms/constants";
import { firstDayOfMonthYmd, formatDate, formatPrice, formatQty, todayYmd } from "@/lib/wms/format";
import { getSaleAmountTotals, SALE_VAT_RATES, type SaleVatRate } from "@/lib/wms/sale-amount";
import type { SaleAmountReport as SaleAmountReportData } from "@/lib/wms/types";
import { saleAmountAction, saleAmountExportAction } from "@/server/actions/reports";

import { PageCard, tableClass } from "../../../_components/wms/page-card";
import { EmptyRow, LoadingRows } from "../../../_components/wms/table-states";
import { useCachedLoad } from "../../../_components/wms/use-cached-load";
import { downloadSaleAmountExcel } from "./sale-amount-excel";

export function SaleAmountReport() {
  const t = useT();
  const [from, setFrom] = useState(firstDayOfMonthYmd());
  const [to, setTo] = useState(todayYmd());
  const [productionLine, setProductionLine] = useState<SaleProductionLine>("BIDET");
  const [vatRate, setVatRate] = useState<SaleVatRate>(0);
  const [exporting, setExporting] = useState(false);

  const { data, loading, refreshing, reload } = useCachedLoad(
    "sale-amount-report",
    "report",
    () => unwrap(saleAmountAction({ from, to, productionLine })),
    [from, to, productionLine],
  );
  const deliveries = data?.deliveries ?? [];
  const columns = 6 + deliveries.length;
  const headerRowSpan = deliveries.length > 0 ? 3 : 1;
  const totals = data ? getSaleAmountTotals(data, vatRate) : null;

  async function exportExcel() {
    setExporting(true);
    try {
      const exportData = await unwrapAs<{
        reports: Record<SaleProductionLine, SaleAmountReportData>;
        documentNumber: string;
      }>(saleAmountExportAction({ from, to }));
      if (exportData) {
        await downloadSaleAmountExcel(exportData.reports, from, to, vatRate, exportData.documentNumber);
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
            <RefreshCw /> {t("Refresh")}
          </Button>
          <Button type="button" variant="outline" disabled={exporting} onClick={() => void exportExcel()}>
            {exporting ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
            {t("Download Excel")}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-3 px-4">
        <Field className="w-40">
          <FieldLabel htmlFor="sale-from">{t("From")}</FieldLabel>
          <CalendarDatePicker id="sale-from" value={from} max={to} onChange={setFrom} />
        </Field>
        <Field className="w-40">
          <FieldLabel htmlFor="sale-to">{t("To")}</FieldLabel>
          <CalendarDatePicker id="sale-to" value={to} min={from} onChange={setTo} />
        </Field>
        <Field className="w-52">
          <FieldLabel htmlFor="sale-production-line">{t("Production line")}</FieldLabel>
          <Select value={productionLine} onValueChange={(value) => setProductionLine(value as SaleProductionLine)}>
            <SelectTrigger id="sale-production-line" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {SALE_PRODUCTION_LINES.map((line) => (
                  <SelectItem key={line.name} value={line.name}>
                    {line.name} ({line.prefixes.join("/")})
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </div>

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
                <TableHead key={delivery.id} className="text-right text-muted-foreground">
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
              <TableRow key={row.itemId}>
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
                  {row.price === null ? "-" : formatPrice(row.price)}
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">
                  {row.amount === null ? "-" : formatPrice(row.amount)}
                </TableCell>
              </TableRow>
            ))}
          {!loading && data && data.rows.length > 0 && totals ? (
            <>
              <TableRow className="bg-muted/50 font-semibold">
                <TableCell colSpan={3 + deliveries.length + 1}>{t("SUB TOTAL")}</TableCell>
                <TableCell />
                <TableCell className="text-right tabular-nums">{formatPrice(totals.subTotal)}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell colSpan={3} className="font-semibold">
                  {t("VAT")}
                </TableCell>
                {deliveries.map((delivery) => (
                  <TableCell key={delivery.id} />
                ))}
                <TableCell />
                <TableCell>
                  <Select value={String(vatRate)} onValueChange={(value) => setVatRate(Number(value) as SaleVatRate)}>
                    <SelectTrigger size="sm" className="w-24" aria-label={t("VAT")}>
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
                <TableCell colSpan={3}>{t("G TOTAL")}</TableCell>
                {deliveries.map((delivery) => (
                  <TableCell key={delivery.id} className="text-right tabular-nums">
                    {formatQty(totals.quantities[delivery.id])}
                  </TableCell>
                ))}
                <TableCell className="text-right tabular-nums">{formatQty(totals.totalQuantity)}</TableCell>
                <TableCell />
                <TableCell className="text-right tabular-nums">{formatPrice(totals.grandTotal)}</TableCell>
              </TableRow>
            </>
          ) : null}
        </TableBody>
      </Table>
      <p className="text-muted-foreground px-4 text-xs">
        {t(
          "Only confirmed sale vouchers with a recognized production-line prefix in the voucher number are included. Prices and item details use the current catalog; missing prices are shown as a dash.",
        )}
      </p>
    </PageCard>
  );
}

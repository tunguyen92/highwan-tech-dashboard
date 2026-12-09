"use client";

import { Download, RefreshCw } from "lucide-react";

import { CalendarDatePicker } from "@/components/calendar-date-picker";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { unwrap } from "@/lib/wms/action-client";
import { downloadCsv } from "@/lib/wms/csv";
import { formatQty } from "@/lib/wms/format";
import { purchaseSalesAction } from "@/server/actions/reports";

import { PageCard, tableClass } from "../../../_components/wms/page-card";
import { EmptyRow, LoadingRows } from "../../../_components/wms/table-states";
import { useCachedLoad } from "../../../_components/wms/use-cached-load";

export function PurchaseSalesReport({
  from,
  to,
  setFrom,
  setTo,
}: {
  from: string;
  to: string;
  setFrom: (value: string) => void;
  setTo: (value: string) => void;
}) {
  const t = useT();
  const { data, loading, failed, refreshing, reload, fetchFresh } = useCachedLoad(
    "purchase-sales-report",
    "report",
    () => unwrap(purchaseSalesAction({ from, to })),
    [from, to],
  );
  const rows = data ?? [];

  async function exportCsv() {
    const freshRows = await fetchFresh();
    if (!freshRows) return;
    downloadCsv(
      `nhap-mua-xuat-ban_${from}_${to}.csv`,
      [t("Code"), t("Name"), t("Spec"), t("UoM"), t("Purchased"), t("Sold")],
      freshRows.map((row) => [row.code, row.name, row.spec ?? "", row.unit, row.purchase, row.sales]),
    );
  }

  return (
    <PageCard
      title={t("Purchases / sales report")}
      description={t("Raw-material receipts and sale issues per item for the selected period.")}
      actions={
        <>
          <Button variant="outline" size="sm" onClick={reload} disabled={refreshing}>
            <RefreshCw data-icon="inline-start" /> {t("Refresh")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={rows.length === 0 || refreshing}
            onClick={() => void exportCsv()}
          >
            <Download data-icon="inline-start" /> {t("Export CSV")}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-3 px-4">
        <Field className="w-40">
          <FieldLabel htmlFor="purchase-sales-from">{t("From")}</FieldLabel>
          <CalendarDatePicker id="purchase-sales-from" value={from} max={to} onChange={setFrom} />
        </Field>
        <Field className="w-40">
          <FieldLabel htmlFor="purchase-sales-to">{t("To")}</FieldLabel>
          <CalendarDatePicker id="purchase-sales-to" value={to} min={from} onChange={setTo} />
        </Field>
      </div>
      <Table className={tableClass}>
        <TableHeader className="[&_tr]:border-t">
          <TableRow>
            <TableHead>{t("Code")}</TableHead>
            <TableHead>{t("Name")}</TableHead>
            <TableHead>{t("Spec")}</TableHead>
            <TableHead>{t("UoM")}</TableHead>
            <TableHead className="text-right">{t("Purchased")}</TableHead>
            <TableHead className="text-right">{t("Sold")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? <LoadingRows columns={6} /> : null}
          {!loading && rows.length === 0 ? (
            <EmptyRow
              columns={6}
              text={t(failed ? "Something went wrong, please try again." : "No activity in this period.")}
            />
          ) : null}
          {!loading &&
            rows.map((row) => (
              <TableRow key={row.itemId}>
                <TableCell className="font-medium">{row.code}</TableCell>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.spec || "-"}</TableCell>
                <TableCell>{row.unit}</TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(row.purchase)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(row.sales)}</TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
      <p className="text-muted-foreground px-4 text-xs">
        {t(
          "Only currently confirmed raw-material receipt and sale issue vouchers are included. Drafts, cancelled vouchers, production and other movements are excluded. Cancelling a voucher changes its original period.",
        )}
      </p>
    </PageCard>
  );
}

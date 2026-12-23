"use client";

import { useEffect, useState } from "react";

import { Download, RefreshCw } from "lucide-react";

import { PageCard, tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { TablePagination } from "@/app/(main)/dashboard/_components/wms/table-pagination";
import { EmptyRow, LoadingRows } from "@/app/(main)/dashboard/_components/wms/table-states";
import { useCachedLoad } from "@/app/(main)/dashboard/_components/wms/use-cached-load";
import { CalendarDatePicker } from "@/components/calendar-date-picker";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/lib/i18n/provider";
import { unwrapAs } from "@/lib/wms/action-client";
import { downloadExcel } from "@/lib/wms/excel";
import { formatQty } from "@/lib/wms/format";
import type { SummaryRow } from "@/lib/wms/types";
import { stockSummaryAction, stockSummaryPageAction } from "@/server/actions/reports";

type CategoryFilter = "ALL" | "MATERIAL" | "SEMI" | "PRODUCT";
type MovementReportPage = {
  rows: SummaryRow[];
  total: number;
  page: number;
  pageSize: number;
};

export function MovementReport({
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
  const [category, setCategory] = useState<CategoryFilter>("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const { data, loading, failed, refreshing, reload } = useCachedLoad(
    "movement-report",
    "report",
    () =>
      unwrapAs<MovementReportPage>(
        stockSummaryPageAction({
          from,
          to,
          category: category === "ALL" ? undefined : category,
          page,
          pageSize,
        }),
      ),
    [from, to, category, page, pageSize],
  );
  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    if (data && page > pageCount) setPage(pageCount);
  }, [data, page, pageCount]);

  async function exportExcel() {
    const freshRows = await unwrapAs<SummaryRow[]>(
      stockSummaryAction({ from, to, category: category === "ALL" ? undefined : category }),
    );
    if (!freshRows) return;
    await downloadExcel(
      `nhap-xuat-ton_${from}_${to}.xlsx`,
      [
        t("Code"),
        t("Name"),
        t("Spec"),
        t("UoM"),
        t("Opening"),
        t("Purchased"),
        t("Sold"),
        t("Production issue"),
        t("Production return"),
        t("Production receipt"),
        t("Other receipt"),
        t("Other issue"),
        t("Total received"),
        t("Total issued"),
        t("Final available stock"),
      ],
      freshRows.map((r) => [
        r.code,
        r.name,
        r.spec ?? "",
        r.unit,
        r.opening,
        r.purchased,
        r.sold,
        r.productionIssue,
        r.productionReturn,
        r.productionReceipt,
        r.otherIn,
        r.otherOut,
        r.in,
        r.out,
        r.closing,
      ]),
    );
  }

  return (
    <PageCard
      title={t("Stock in / out / balance report")}
      description={t(
        "Opening balance, all purchase/sales, production and other movements, plus closing balance per item.",
      )}
      actions={
        <>
          <Button variant="outline" size="sm" onClick={reload} disabled={refreshing}>
            <RefreshCw /> {t("Refresh")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={rows.length === 0 || refreshing}
            onClick={() => void exportExcel()}
          >
            <Download /> {t("Export Excel")}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-3 px-4">
        <Field className="w-40">
          <FieldLabel htmlFor="nxt-from">{t("From")}</FieldLabel>
          <CalendarDatePicker
            id="nxt-from"
            value={from}
            max={to}
            onChange={(value) => {
              setFrom(value);
              setPage(1);
            }}
          />
        </Field>
        <Field className="w-40">
          <FieldLabel htmlFor="nxt-to">{t("To")}</FieldLabel>
          <CalendarDatePicker
            id="nxt-to"
            value={to}
            min={from}
            onChange={(value) => {
              setTo(value);
              setPage(1);
            }}
          />
        </Field>
        <Tabs
          value={category}
          onValueChange={(value) => {
            setCategory(value as CategoryFilter);
            setPage(1);
          }}
        >
          <TabsList>
            <TabsTrigger value="ALL">{t("All")}</TabsTrigger>
            <TabsTrigger value="MATERIAL">{t("Raw material")}</TabsTrigger>
            <TabsTrigger value="SEMI">{t("Semi-finished")}</TabsTrigger>
            <TabsTrigger value="PRODUCT">{t("Finished product")}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="overflow-x-auto">
        <Table className={`${tableClass} min-w-[1600px]`}>
          <TableHeader className="[&_tr]:border-t">
            <TableRow>
              <TableHead>{t("Code")}</TableHead>
              <TableHead>{t("Name")}</TableHead>
              <TableHead>{t("Spec")}</TableHead>
              <TableHead>{t("UoM")}</TableHead>
              <TableHead className="text-right">{t("Opening")}</TableHead>
              <TableHead className="text-right">{t("Purchased")}</TableHead>
              <TableHead className="text-right">{t("Sold")}</TableHead>
              <TableHead className="text-right">{t("Production issue")}</TableHead>
              <TableHead className="text-right">{t("Production return")}</TableHead>
              <TableHead className="text-right">{t("Production receipt")}</TableHead>
              <TableHead className="text-right">{t("Other receipt")}</TableHead>
              <TableHead className="text-right">{t("Other issue")}</TableHead>
              <TableHead className="text-right">{t("Total received")}</TableHead>
              <TableHead className="text-right">{t("Total issued")}</TableHead>
              <TableHead className="text-right">{t("Final available stock")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <LoadingRows columns={15} /> : null}
            {!loading && rows.length === 0 ? (
              <EmptyRow
                columns={15}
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
                  <TableCell className="text-right tabular-nums">{formatQty(row.opening)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.purchased)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.sold)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.productionIssue)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.productionReturn)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.productionReceipt)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.otherIn)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.otherOut)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.in)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(row.out)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatQty(row.closing)}</TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </div>
      <TablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
      <p className="text-muted-foreground px-4 text-xs">
        {t(
          "Cancelled vouchers are recorded with a reversal dated on the day of cancellation: cancelling an issue shows in the In column of that period, cancelling a receipt shows in the Out column. Closed periods therefore never change.",
        )}
      </p>
    </PageCard>
  );
}

"use client";

import { useEffect, useState } from "react";

import { Download, RefreshCw } from "lucide-react";

import { PageCard, tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { QtyInput } from "@/app/(main)/dashboard/_components/wms/qty-input";
import { ReconStatusBadge } from "@/app/(main)/dashboard/_components/wms/status-badges";
import { TablePagination } from "@/app/(main)/dashboard/_components/wms/table-pagination";
import { EmptyRow, LoadingRows } from "@/app/(main)/dashboard/_components/wms/table-states";
import { useCachedLoad } from "@/app/(main)/dashboard/_components/wms/use-cached-load";
import { CalendarDatePicker } from "@/components/calendar-date-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { unwrapAs } from "@/lib/wms/action-client";
import { DEFAULT_RECONCILIATION_TOLERANCE_PERCENT } from "@/lib/wms/constants";
import { downloadExcel } from "@/lib/wms/excel";
import { currentPeriod, formatQty } from "@/lib/wms/format";
import type { ReconResult } from "@/lib/wms/types";
import { reconciliationAction, reconciliationPageAction } from "@/server/actions/reports";

const STATUS_TEXT = {
  OVER: "Over norm",
  NO_NORM: "No BOM",
  UNDER: "Issued less than norm",
  OK: "Normal",
};

type ReconciliationReportPage = ReconResult & {
  total: number;
  over: number;
  page: number;
  pageSize: number;
};

export function ReconciliationReport() {
  const t = useT();
  const [period, setPeriod] = useState(currentPeriod());
  const [tolerance, setTolerance] = useState(String(DEFAULT_RECONCILIATION_TOLERANCE_PERCENT));
  const [onlyAbnormal, setOnlyAbnormal] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const { data, loading, failed, refreshing, reload } = useCachedLoad(
    "reconciliation-report",
    "report",
    () =>
      unwrapAs<ReconciliationReportPage>(
        reconciliationPageAction({
          period,
          tolerancePercent: tolerance === "" ? 0 : Number(tolerance),
          onlyAbnormal,
          page,
          pageSize,
        }),
      ),
    [period, tolerance, onlyAbnormal, page, pageSize],
  );
  const rows = data?.rows ?? [];
  const skipped = data?.skipped ?? [];
  const over = data?.over ?? 0;
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    if (data && page > pageCount) setPage(pageCount);
  }, [data, page, pageCount]);

  async function exportExcel() {
    const fresh = await unwrapAs<ReconResult>(
      reconciliationAction({
        period,
        tolerancePercent: tolerance === "" ? 0 : Number(tolerance),
        onlyAbnormal,
      }),
    );
    if (!fresh) return;
    await downloadExcel(
      `doi-chieu-dinh-muc_${period}.xlsx`,
      [
        t("Code"),
        t("Name"),
        t("Spec"),
        t("UoM"),
        t("Per BOM"),
        t("Max allowed"),
        t("Actually issued"),
        t("Difference"),
        t("% difference"),
        t("Status"),
      ],
      fresh.rows.map((r) => [
        r.code,
        r.name,
        r.spec ?? "",
        r.unit,
        r.norm,
        r.allowed,
        r.actual,
        r.diff,
        r.diffPercent,
        t(STATUS_TEXT[r.status]),
      ]),
    );
  }

  return (
    <PageCard
      title={t("Monthly BOM reconciliation")}
      description={t("Compares direct BOM consumption with products received from production, using the active BOMs.")}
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
        <Field className="w-44">
          <FieldLabel htmlFor="rc-period">{t("Month")}</FieldLabel>
          <CalendarDatePicker
            id="rc-period"
            type="month"
            value={period}
            onChange={(value) => {
              setPeriod(value);
              setPage(1);
            }}
          />
        </Field>
        <Field className="w-44">
          <FieldLabel htmlFor="rc-tol">{t("General tolerance (%)")}</FieldLabel>
          <QtyInput
            id="rc-tol"
            value={tolerance}
            onChange={(value) => {
              setTolerance(value);
              setPage(1);
            }}
          />
        </Field>
        <Field orientation="horizontal" className="w-auto pb-1.5">
          <Switch
            id="rc-abnormal"
            checked={onlyAbnormal}
            onCheckedChange={(checked) => {
              setOnlyAbnormal(checked);
              setPage(1);
            }}
          />
          <FieldLabel htmlFor="rc-abnormal" className="font-normal">
            {t("Only abnormal lines")}
          </FieldLabel>
        </Field>
        {!loading && over > 0 ? (
          <Badge variant="destructive">
            {over} {t("item(s) over norm")}
          </Badge>
        ) : null}
      </div>

      {skipped.length > 0 ? (
        <div className="mx-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/15 dark:text-amber-300">
          {t("Could not calculate the requirement for")}{" "}
          {skipped.map((p) => `${p.code}${p.spec ? ` · ${p.spec}` : ""} (${formatQty(p.quantity)})`).join(", ")}{" "}
          {t("because they have no active BOM. Materials of these products appear as 'No BOM' if they were issued.")}
        </div>
      ) : null}

      <Table className={tableClass}>
        <TableHeader className="[&_tr]:border-t">
          <TableRow>
            <TableHead>{t("Code")}</TableHead>
            <TableHead>{t("Name")}</TableHead>
            <TableHead>{t("Spec")}</TableHead>
            <TableHead>{t("UoM")}</TableHead>
            <TableHead className="text-right">{t("Per BOM")}</TableHead>
            <TableHead className="text-right">{t("Max allowed")}</TableHead>
            <TableHead className="text-right">{t("Actually issued")}</TableHead>
            <TableHead className="text-right">{t("Difference")}</TableHead>
            <TableHead className="text-right">%</TableHead>
            <TableHead>{t("Status")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? <LoadingRows columns={10} /> : null}
          {!loading && rows.length === 0 ? (
            <EmptyRow
              columns={10}
              text={t(failed ? "Something went wrong, please try again." : "No data for this month.")}
            />
          ) : null}
          {!loading &&
            rows.map((row) => (
              <TableRow key={row.itemId}>
                <TableCell className="font-medium">{row.code}</TableCell>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.spec || "-"}</TableCell>
                <TableCell>{row.unit}</TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(row.norm)}</TableCell>
                <TableCell className="text-muted-foreground text-right tabular-nums">
                  {formatQty(row.allowed)}
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatQty(row.actual)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(row.diff)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.diffPercent === null ? "-" : `${row.diffPercent > 0 ? "+" : ""}${formatQty(row.diffPercent)}%`}
                </TableCell>
                <TableCell>
                  <ReconStatusBadge status={row.status} />
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
      <TablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
      <ul className="text-muted-foreground list-disc space-y-1 px-8 text-xs">
        <li>
          {t(
            "Requirement = (products received from production in the month, net of cancellations) * their direct active BOM.",
          )}
        </li>
        <li>
          {t(
            'Actual usage comes from the BOM component movements created with production receipts. Sales and other issue vouchers are not counted as production usage. Legacy production issue vouchers are still included. Items marked "Not reconciled" are ignored.',
          )}
        </li>
        <li>
          {t(
            "For each production receipt, direct component consumption and output receipt are posted atomically, so work in progress does not need a separate production issue voucher.",
          )}
        </li>
        <li>
          {t(
            "If a BOM is changed mid-month, that month's figures are only approximate because the currently active version is used.",
          )}
        </li>
      </ul>
    </PageCard>
  );
}

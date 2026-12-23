"use client";

import { useEffect, useState } from "react";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";

import { PageCard, tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { SearchBox } from "@/app/(main)/dashboard/_components/wms/search-box";
import { EmptyRow, LoadingRows } from "@/app/(main)/dashboard/_components/wms/table-states";
import { useCachedLoad } from "@/app/(main)/dashboard/_components/wms/use-cached-load";
import { useCan } from "@/app/(main)/dashboard/_components/wms/user-context";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { unwrapAs } from "@/lib/wms/action-client";
import { formatDate, formatPrice } from "@/lib/wms/format";
import type { ItemPriceVersionDTO } from "@/lib/wms/types";
import { listItemPriceVersionsAction } from "@/server/actions/item-prices";

import { PriceVersionDialog } from "./price-version-dialog";

type PriceListResult = {
  rows: ItemPriceVersionDTO[];
  total: number;
  page: number;
  pageSize: number;
};

export function PricesScreen() {
  const t = useT();
  const canWriteItems = useCan("item:write");
  const canReadPrice = useCan("item:price:read");
  const canWrite = canWriteItems && canReadPrice;
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [adding, setAdding] = useState<string | undefined | null>(null);

  const { data, loading, failed } = useCachedLoad(
    "item-price-versions",
    "catalog",
    () =>
      unwrapAs<PriceListResult>(
        listItemPriceVersionsAction({
          q: q || undefined,
          page,
          pageSize,
        }),
      ),
    [q, page, pageSize],
  );
  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStart = Math.max(1, Math.min(currentPage - 2, pageCount - 4));
  const pages = Array.from({ length: Math.min(5, pageCount) }, (_, index) => pageStart + index);

  useEffect(() => {
    if (data && page > pageCount) setPage(pageCount);
  }, [data, page, pageCount]);

  return (
    <>
      <PageCard
        title={t("Finished product prices")}
        description={t(
          "Manage effective-dated prices for semi-finished and finished products. Reports use the version valid on each voucher date.",
        )}
        actions={
          <>
            <SearchBox
              className="md:w-72"
              placeholder={t("Search by code, name, or specifications...")}
              value={q}
              onSearch={(value) => {
                setQ(value);
                setPage(1);
              }}
            />
            {canWrite ? (
              <Button size="sm" onClick={() => setAdding(undefined)}>
                <Plus data-icon="inline-start" />
                {t("Add price version")}
              </Button>
            ) : null}
          </>
        }
      >
        <Table className={tableClass}>
          <TableHeader className="[&_tr]:border-t">
            <TableRow>
              <TableHead>{t("Code")}</TableHead>
              <TableHead>{t("Name")}</TableHead>
              <TableHead>{t("Spec")}</TableHead>
              <TableHead className="text-right">{t("Price (VND)")}</TableHead>
              <TableHead>{t("Effective from")}</TableHead>
              <TableHead>{t("Notes")}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <LoadingRows columns={7} /> : null}
            {!loading && rows.length === 0 ? (
              <EmptyRow
                columns={7}
                text={t(failed ? "Something went wrong, please try again." : "No price versions yet.")}
              />
            ) : null}
            {!loading &&
              rows.map((row) => (
                <TableRow key={row._id}>
                  <TableCell className="font-medium">{row.itemCode}</TableCell>
                  <TableCell>{row.itemName}</TableCell>
                  <TableCell>{row.itemSpec || "-"}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatPrice(row.price)}</TableCell>
                  <TableCell>{formatDate(row.effectiveFrom)}</TableCell>
                  <TableCell className="text-muted-foreground">{row.note || "-"}</TableCell>
                  <TableCell>
                    {canWrite ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("Add price version for {code}", { code: row.itemCode })}
                        onClick={() => setAdding(row.itemId)}
                      >
                        <Plus />
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
        <footer className="bg-background flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-3 border-t px-4 py-2 text-sm">
          <div className="text-muted-foreground flex flex-wrap items-center gap-4">
            <span className="tabular-nums" aria-live="polite">
              {t("{start}–{end} of {total} price versions", {
                start: total ? (currentPage - 1) * pageSize + 1 : 0,
                end: Math.min(currentPage * pageSize, total),
                total,
              })}
            </span>
            <div className="flex items-center gap-2">
              <label htmlFor="prices-page-size">{t("Rows per page")}</label>
              <Select
                value={String(pageSize)}
                onValueChange={(value) => {
                  setPageSize(Number(value));
                  setPage(1);
                }}
              >
                <SelectTrigger id="prices-page-size" size="sm" className="w-16">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent side="top">
                  <SelectGroup>
                    {[10, 20, 50, 100].map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          <nav aria-label={t("Price pages")} className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t("Previous page")}
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft />
            </Button>
            {pages.map((pageNumber) => (
              <Button
                key={pageNumber}
                variant={pageNumber === currentPage ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label={t("Page {page}", { page: pageNumber })}
                aria-current={pageNumber === currentPage ? "page" : undefined}
                onClick={() => setPage(pageNumber)}
              >
                {pageNumber}
              </Button>
            ))}
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t("Next page")}
              disabled={currentPage >= pageCount}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight />
            </Button>
          </nav>
        </footer>
      </PageCard>
      {adding !== null ? <PriceVersionDialog itemId={adding} onClose={() => setAdding(null)} /> : null}
    </>
  );
}

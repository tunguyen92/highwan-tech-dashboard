"use client";

import { useId } from "react";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/i18n/provider";

const PAGE_SIZES = [10, 25, 50, 100];

export function TablePagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  summaryKey = "{start}–{end} of {total} items",
  navigationLabel = "Item pages",
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  summaryKey?: string;
  navigationLabel?: string;
}) {
  const t = useT();
  const pageSizeId = useId();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStart = Math.max(1, Math.min(currentPage - 2, pageCount - 4));
  const pages = Array.from({ length: Math.min(5, pageCount) }, (_, index) => pageStart + index);

  return (
    <footer className="bg-background flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-3 border-t px-4 py-2 text-sm">
      <div className="text-muted-foreground flex flex-wrap items-center gap-4">
        <span className="tabular-nums" aria-live="polite">
          {t(summaryKey, {
            start: total ? (currentPage - 1) * pageSize + 1 : 0,
            end: Math.min(currentPage * pageSize, total),
            total,
          })}
        </span>
        <div className="flex items-center gap-2">
          <label htmlFor={pageSizeId}>{t("Rows per page")}</label>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => {
              onPageSizeChange(Number(value));
              onPageChange(1);
            }}
          >
            <SelectTrigger id={pageSizeId} size="sm" className="w-16">
              <SelectValue />
            </SelectTrigger>
            <SelectContent side="top">
              <SelectGroup>
                {PAGE_SIZES.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </div>
      <nav aria-label={t(navigationLabel)} className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={t("Previous page")}
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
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
            onClick={() => onPageChange(pageNumber)}
          >
            {pageNumber}
          </Button>
        ))}
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={t("Next page")}
          disabled={currentPage >= pageCount}
          onClick={() => onPageChange(currentPage + 1)}
        >
          <ChevronRight />
        </Button>
      </nav>
    </footer>
  );
}

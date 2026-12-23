"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import { Plus } from "lucide-react";

import { PageCard, tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { SearchBox } from "@/app/(main)/dashboard/_components/wms/search-box";
import { BomStatusBadge } from "@/app/(main)/dashboard/_components/wms/status-badges";
import { TablePagination } from "@/app/(main)/dashboard/_components/wms/table-pagination";
import { EmptyRow, LoadingRows } from "@/app/(main)/dashboard/_components/wms/table-states";
import { useCachedLoad } from "@/app/(main)/dashboard/_components/wms/use-cached-load";
import { useCan } from "@/app/(main)/dashboard/_components/wms/user-context";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { unwrapAs } from "@/lib/wms/action-client";
import { BOM_STATUS_LABEL, type BomStatus } from "@/lib/wms/constants";
import { formatDate } from "@/lib/wms/format";
import type { BomListRow } from "@/lib/wms/types";
import { listBomsPageAction } from "@/server/actions/boms";

import { CreateBomDialog } from "./create-bom-dialog";

type StatusFilter = "ALL" | BomStatus;
type BomListResult = { rows: BomListRow[]; total: number; page: number; pageSize: number };

export function BomsScreen() {
  const t = useT();
  const canWrite = useCan("bom:write");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [creating, setCreating] = useState(false);

  const { data, loading, failed } = useCachedLoad(
    "boms",
    "catalog",
    () =>
      unwrapAs<BomListResult>(
        listBomsPageAction({
          q: q || undefined,
          status: status === "ALL" ? undefined : status,
          page,
          pageSize,
        }),
      ),
    [q, status, page, pageSize],
  );

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    if (data && page > pageCount) setPage(pageCount);
  }, [data, page, pageCount]);

  return (
    <>
      <PageCard
        title={t("BOM (bill of materials)")}
        description={t(
          "Multi-level BOM: a finished product consists of semi-finished items, which consist of raw materials. An active version cannot be edited; create a new version to change it.",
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
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus /> {t("Create BOM")}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="px-4">
          <Select
            value={status}
            onValueChange={(value) => {
              setStatus(value as StatusFilter);
              setPage(1);
            }}
          >
            <SelectTrigger size="sm">
              <span className="text-muted-foreground">{t("Status")}:</span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectGroup>
                <SelectItem value="ALL">{t("All")}</SelectItem>
                {(Object.keys(BOM_STATUS_LABEL) as BomStatus[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    {t(BOM_STATUS_LABEL[key])}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <Table className={tableClass}>
          <TableHeader className="[&_tr]:border-t">
            <TableRow>
              <TableHead>{t("Code")}</TableHead>
              <TableHead>{t("Name")}</TableHead>
              <TableHead>{t("Spec")}</TableHead>
              <TableHead>{t("Version")}</TableHead>
              <TableHead>{t("Status")}</TableHead>
              <TableHead className="text-right">{t("Components")}</TableHead>
              <TableHead>{t("Effective from")}</TableHead>
              <TableHead>{t("Updated")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <LoadingRows columns={8} /> : null}
            {!loading && rows.length === 0 ? (
              <EmptyRow columns={8} text={t(failed ? "Something went wrong, please try again." : "No BOMs yet.")} />
            ) : null}
            {!loading &&
              rows.map((bom) => (
                <TableRow key={bom._id}>
                  <TableCell className="font-medium">
                    <Link
                      href={`/dashboard/warehouse/boms/${bom._id}`}
                      prefetch={false}
                      className="text-primary underline underline-offset-4"
                    >
                      {bom.outputItemCode}
                    </Link>
                  </TableCell>
                  <TableCell>{bom.outputItemName || bom.outputItemCode}</TableCell>
                  <TableCell>{bom.outputItemSpec || "-"}</TableCell>
                  <TableCell className="tabular-nums">v{bom.version}</TableCell>
                  <TableCell>
                    <BomStatusBadge status={bom.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{bom.lineCount}</TableCell>
                  <TableCell>{formatDate(bom.effectiveFrom)}</TableCell>
                  <TableCell className="text-muted-foreground">{formatDate(bom.updatedAt)}</TableCell>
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
          summaryKey="{start}–{end} of {total} BOMs"
          navigationLabel="BOM pages"
        />
      </PageCard>

      {creating ? <CreateBomDialog open onOpenChange={setCreating} /> : null}
    </>
  );
}

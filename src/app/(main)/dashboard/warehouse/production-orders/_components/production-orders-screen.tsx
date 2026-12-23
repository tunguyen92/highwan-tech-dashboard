"use client";

import { useEffect, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Plus } from "lucide-react";

import { PageCard, tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { SearchBox } from "@/app/(main)/dashboard/_components/wms/search-box";
import { ProductionOrderStatusBadge } from "@/app/(main)/dashboard/_components/wms/status-badges";
import { TablePagination } from "@/app/(main)/dashboard/_components/wms/table-pagination";
import { EmptyRow, LoadingRows } from "@/app/(main)/dashboard/_components/wms/table-states";
import { useCachedLoad } from "@/app/(main)/dashboard/_components/wms/use-cached-load";
import { useCan } from "@/app/(main)/dashboard/_components/wms/user-context";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { unwrapAs } from "@/lib/wms/action-client";
import {
  PRODUCTION_ORDER_STATUS_LABEL,
  type ProductionOrderStatus,
  SALE_PRODUCTION_LINE_NAMES,
} from "@/lib/wms/constants";
import { formatDate, formatQty } from "@/lib/wms/format";
import type { ProductionOrderListRow } from "@/lib/wms/types";
import { listProductionOrdersAction } from "@/server/actions/production-orders";

import { CreateProductionOrdersDialog } from "./create-production-orders-dialog";

type ListResult = {
  rows: ProductionOrderListRow[];
  total: number;
  page: number;
  pageSize: number;
};
export function ProductionOrdersScreen() {
  const t = useT();
  const router = useRouter();
  const canWrite = useCan("production:write");
  const [status, setStatus] = useState<"ALL" | ProductionOrderStatus>("ALL");
  const [productionLine, setProductionLine] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [creating, setCreating] = useState(false);

  const { data, loading, failed, reload } = useCachedLoad(
    "production-orders",
    "warehouse",
    () =>
      unwrapAs<ListResult>(
        listProductionOrdersAction({
          status: status === "ALL" ? undefined : status,
          productionLine: productionLine === "ALL" ? undefined : productionLine,
          q: search || undefined,
          page,
          pageSize,
        }),
      ),
    [status, productionLine, search, page, pageSize],
  );
  const rows = data?.rows ?? [];
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize));

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  return (
    <>
      <PageCard
        title={t("Production orders")}
        description={t(
          "Track each production order separately. Issued, returned and consumed materials remain visible on the production line while the order is paused.",
        )}
        actions={
          <>
            <SearchBox
              className="md:w-72"
              placeholder={t("Search by order, code, name, or specifications...")}
              value={search}
              onSearch={(value) => {
                setSearch(value);
                setPage(1);
              }}
            />
            {canWrite ? (
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus data-icon="inline-start" />
                {t("Create production order")}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex flex-wrap gap-2 px-4">
          <Select
            value={status}
            onValueChange={(value) => {
              setStatus(value as "ALL" | ProductionOrderStatus);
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
                {(Object.keys(PRODUCTION_ORDER_STATUS_LABEL) as ProductionOrderStatus[]).map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(PRODUCTION_ORDER_STATUS_LABEL[value])}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select
            value={productionLine}
            onValueChange={(value) => {
              setProductionLine(value);
              setPage(1);
            }}
          >
            <SelectTrigger size="sm" aria-label={t("Production line")}>
              <span className="text-muted-foreground">{t("Production line")}:</span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectGroup>
                <SelectItem value="ALL">{t("All")}</SelectItem>
                {SALE_PRODUCTION_LINE_NAMES.map((line) => (
                  <SelectItem key={line} value={line}>
                    {line}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <Table className={tableClass}>
          <TableHeader className="[&_tr]:border-t">
            <TableRow>
              <TableHead>{t("Order no.")}</TableHead>
              <TableHead>{t("Finished product")}</TableHead>
              <TableHead>{t("Production line")}</TableHead>
              <TableHead className="text-right">{t("Completed")}</TableHead>
              <TableHead className="text-right">{t("Items on the production line")}</TableHead>
              <TableHead>{t("Created")}</TableHead>
              <TableHead>{t("Status")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <LoadingRows columns={7} /> : null}
            {!loading && rows.length === 0 ? (
              <EmptyRow
                columns={7}
                text={t(failed ? "Something went wrong, please try again." : "No production orders yet.")}
              />
            ) : null}
            {!loading &&
              rows.map((order) => (
                <TableRow key={order._id}>
                  <TableCell>
                    <Button variant="link" className="h-auto p-0 font-medium underline underline-offset-4" asChild>
                      <Link href={`/dashboard/warehouse/production-orders/${order._id}`}>{order.orderNo}</Link>
                    </Button>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{order.productCode}</div>
                    <div className="text-muted-foreground text-xs">{order.productName}</div>
                  </TableCell>
                  <TableCell>{order.productionLine || "-"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatQty(order.completedQuantity)} / {formatQty(order.plannedQuantity)} {order.unit}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{order.wipLineCount}</TableCell>
                  <TableCell>{formatDate(order.createdAt)}</TableCell>
                  <TableCell>
                    <ProductionOrderStatusBadge status={order.status} />
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={data?.total ?? 0}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          summaryKey="{start}–{end} of {total} records"
          navigationLabel="Record pages"
        />
      </PageCard>
      {creating ? (
        <CreateProductionOrdersDialog
          initialLine={productionLine === "ALL" ? undefined : productionLine}
          onClose={() => setCreating(false)}
          onCreated={(line, ids) => {
            setCreating(false);
            if (ids.length === 1) {
              router.push(`/dashboard/warehouse/production-orders/${ids[0]}`);
              return;
            }
            setStatus("ALL");
            setSearch("");
            setPage(1);
            setProductionLine(line);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

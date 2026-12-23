"use client";

import { useEffect, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/app/(main)/dashboard/_components/wms/confirm-dialogs";
import { PageCard, tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { SearchBox } from "@/app/(main)/dashboard/_components/wms/search-box";
import { ItemCategoryBadge } from "@/app/(main)/dashboard/_components/wms/status-badges";
import { EmptyRow, LoadingRows } from "@/app/(main)/dashboard/_components/wms/table-states";
import { useCachedLoad } from "@/app/(main)/dashboard/_components/wms/use-cached-load";
import { useCan } from "@/app/(main)/dashboard/_components/wms/user-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrap, unwrapAs } from "@/lib/wms/action-client";
import type { ItemCategory } from "@/lib/wms/constants";
import { formatPrice, formatQty } from "@/lib/wms/format";
import type { ItemDTO } from "@/lib/wms/types";
import { deleteItemAction, listItemsPageAction, setItemActiveAction } from "@/server/actions/items";

import { ItemFormDialog } from "./item-form-dialog";
import { WhereUsedDialog } from "./where-used-dialog";

type CategoryFilter = "ALL" | ItemCategory;
type ItemListResult = { rows: ItemDTO[]; total: number; page: number; pageSize: number };

export function ItemsScreen() {
  const t = useT();
  const queryClient = useQueryClient();
  const canWrite = useCan("item:write");
  const canDelete = useCan("item:delete");
  const canReadPrice = useCan("item:price:read");
  const columnCount = canReadPrice ? 10 : 9;
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("ALL");
  const [inactiveOnly, setInactiveOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [form, setForm] = useState<{ item: ItemDTO | null } | null>(null);
  const [whereUsed, setWhereUsed] = useState<ItemDTO | null>(null);
  const [toggle, setToggle] = useState<ItemDTO | null>(null);
  const [deleting, setDeleting] = useState<ItemDTO | null>(null);

  const { data, loading, failed, reload } = useCachedLoad(
    "items",
    "catalog",
    () =>
      unwrapAs<ItemListResult>(
        listItemsPageAction({
          category: category === "ALL" ? undefined : category,
          q: q || undefined,
          inactiveOnly,
          page,
          pageSize,
        }),
      ),
    [category, inactiveOnly, q, page, pageSize],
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
        title={t("Item catalog")}
        description={t(
          "Classify items and configure whether each one can be purchased, sold, manufactured or consumed.",
        )}
        actions={
          <>
            <SearchBox
              className="md:w-80"
              placeholder={t("Search by code, name, or specifications...")}
              value={q}
              onSearch={(value) => {
                setQ(value);
                setPage(1);
              }}
            />
            {canWrite ? (
              <Button size="sm" onClick={() => setForm({ item: null })}>
                <Plus /> {t("Add item")}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-4">
          <Tabs
            value={category}
            onValueChange={(value) => {
              setCategory(value as CategoryFilter);
              setPage(1);
            }}
          >
            <TabsList className="gap-2">
              <TabsTrigger value="ALL">{t("All")}</TabsTrigger>
              <TabsTrigger value="MATERIAL">{t("Raw material")}</TabsTrigger>
              <TabsTrigger value="SEMI">{t("Semi-finished")}</TabsTrigger>
              <TabsTrigger value="PRODUCT">{t("Finished product")}</TabsTrigger>
            </TabsList>
          </Tabs>
          <Field orientation="horizontal" className="w-auto">
            <Switch
              id="show-inactive"
              checked={inactiveOnly}
              onCheckedChange={(checked) => {
                setInactiveOnly(checked);
                setPage(1);
              }}
            />
            <FieldLabel htmlFor="show-inactive" className="font-normal">
              {inactiveOnly ? t("Show active items") : t("Show discontinued items")}
            </FieldLabel>
          </Field>
        </div>

        <Table className={tableClass}>
          <TableHeader className="[&_tr]:border-t">
            <TableRow>
              <TableHead>{t("Code")}</TableHead>
              <TableHead>{t("Name")}</TableHead>
              <TableHead>{t("Spec")}</TableHead>
              <TableHead>{t("Production line")}</TableHead>
              <TableHead>{t("Category")}</TableHead>
              <TableHead>{t("UoM")}</TableHead>
              {canReadPrice ? <TableHead className="text-right">{t("Price (VND)")}</TableHead> : null}
              <TableHead className="text-right">{t("Minimum stock")}</TableHead>
              <TableHead>{t("Notes")}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <LoadingRows columns={columnCount} /> : null}
            {!loading && rows.length === 0 ? (
              <EmptyRow
                columns={columnCount}
                text={t(failed ? "Something went wrong, please try again." : "No items.")}
              />
            ) : null}
            {!loading &&
              rows.map((item) => (
                <TableRow key={item._id} className={item.isActive ? "" : "opacity-60"}>
                  <TableCell className="font-medium">{item.code}</TableCell>
                  <TableCell>{item.name}</TableCell>
                  <TableCell>{item.spec || "-"}</TableCell>
                  <TableCell>{item.productionLine || "-"}</TableCell>
                  <TableCell>
                    <ItemCategoryBadge category={item.category} />
                  </TableCell>
                  <TableCell>{item.unit}</TableCell>
                  {canReadPrice ? (
                    <TableCell className="text-right tabular-nums">
                      {item.price ? formatPrice(item.price) : "-"}
                    </TableCell>
                  ) : null}
                  <TableCell className="text-right tabular-nums">
                    {item.isStocked ? formatQty(item.minStock) : "-"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {item.isActive ? null : <Badge variant="secondary">{t("Inactive")}</Badge>}
                      {item.excludeFromReconciliation ? <Badge variant="outline">{t("Not reconciled")}</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={t("Actions")}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuGroup>
                          {canWrite ? (
                            <DropdownMenuItem onClick={() => setForm({ item })}>{t("Edit")}</DropdownMenuItem>
                          ) : null}
                          <DropdownMenuItem onClick={() => setWhereUsed(item)}>
                            {t("Used in which BOMs")}
                          </DropdownMenuItem>
                          {canWrite ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => setToggle(item)}>
                                {item.isActive ? t("Deactivate") : t("Reactivate")}
                              </DropdownMenuItem>
                            </>
                          ) : null}
                          {canDelete ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" onClick={() => setDeleting(item)}>
                                {t("Delete")}
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
        <footer className="bg-background flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-3 border-t px-4 py-2 text-sm">
          <div className="text-muted-foreground flex flex-wrap items-center gap-4">
            <span className="tabular-nums" aria-live="polite">
              {t("{start}–{end} of {total} items", {
                start: total ? (currentPage - 1) * pageSize + 1 : 0,
                end: Math.min(currentPage * pageSize, total),
                total,
              })}
            </span>
            <div className="flex items-center gap-2">
              <label htmlFor="items-page-size">{t("Rows per page")}</label>
              <Select
                value={String(pageSize)}
                onValueChange={(value) => {
                  setPageSize(Number(value));
                  setPage(1);
                }}
              >
                <SelectTrigger id="items-page-size" size="sm" className="w-16">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent side="top">
                  <SelectGroup>
                    {[10, 25, 50, 100].map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          <nav aria-label={t("Item pages")} className="flex items-center gap-1">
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

      {form ? (
        <ItemFormDialog
          key={form.item?._id ?? "new"}
          item={form.item}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
          }}
        />
      ) : null}
      <WhereUsedDialog item={whereUsed} onClose={() => setWhereUsed(null)} />
      <ConfirmDialog
        open={toggle !== null}
        onOpenChange={(open) => !open && setToggle(null)}
        title={
          toggle?.isActive
            ? t("Deactivate {code}?", { code: toggle?.code })
            : t("Reactivate {code}?", { code: toggle?.code })
        }
        description={
          toggle?.isActive
            ? t("The item will no longer appear when creating new vouchers and BOMs. Existing data is kept.")
            : undefined
        }
        confirmLabel={t("OK")}
        onConfirm={async () => {
          if (!toggle) return;
          const result = await unwrap(
            invalidateWmsAfter(setItemActiveAction(toggle._id, !toggle.isActive), queryClient).then((response) =>
              response.ok ? { ...response, data: true } : response,
            ),
          );
          if (result) {
            toast.success(t("Updated."));
            setToggle(null);
            reload();
          }
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("Delete item {code}?", { code: deleting?.code })}
        description={t("This item will be permanently deleted. If it is used by a BOM, the BOM must be deleted first.")}
        confirmLabel={t("Delete")}
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          const result = await unwrap(
            invalidateWmsAfter(deleteItemAction(deleting._id), queryClient).then((response) =>
              response.ok ? { ...response, data: true } : response,
            ),
          );
          if (result) {
            toast.success(t("Item deleted."));
            setDeleting(null);
            reload();
          }
        }}
      />
    </>
  );
}

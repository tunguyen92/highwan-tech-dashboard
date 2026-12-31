"use client";

import { Plus, Trash2 } from "lucide-react";

import { ItemPicker } from "@/app/(main)/dashboard/_components/wms/item-picker";
import { tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { QtyInput } from "@/app/(main)/dashboard/_components/wms/qty-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { type SaleProductionLine, VOUCHER_RULES, type VoucherRemarkUnit, type VoucherType } from "@/lib/wms/constants";
import { formatQty } from "@/lib/wms/format";
import type { ItemDTO } from "@/lib/wms/types";

import { formatVoucherRemark } from "./voucher-paper";
import { VoucherRemarkInput } from "./voucher-remark-input";

export type VoucherSheetLine = {
  itemId: string | null;
  quantity: string;
  remarkText: string;
  remarkUnit: VoucherRemarkUnit | "";
  note: string;
};

export function VoucherSheetLines({
  lines,
  fieldIds,
  itemById,
  type,
  productionLine,
  editable,
  onAddLine,
  onPatchLine,
  onRemoveLine,
}: {
  lines: VoucherSheetLine[];
  fieldIds: string[];
  itemById: Map<string, ItemDTO>;
  type: VoucherType;
  productionLine: SaleProductionLine | null;
  editable: boolean;
  onAddLine: () => void;
  onPatchLine: (index: number, patch: Partial<VoucherSheetLine>) => void;
  onRemoveLine: (index: number) => void;
}) {
  const t = useT();

  return (
    <>
      {editable ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={onAddLine}>
            <Plus /> {t("Add line")}
          </Button>
        </div>
      ) : null}

      <div className="rounded-lg border">
        <Table className={tableClass}>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">#</TableHead>
              <TableHead className="w-[38%]">{t("Items")}</TableHead>
              <TableHead className="w-16">{t("UoM")}</TableHead>
              <TableHead className="w-36 text-right">{t("Quantity")}</TableHead>
              <TableHead>{t("Notes")}</TableHead>
              <TableHead className="w-48">{t("Remark")}</TableHead>
              {editable ? <TableHead className="w-10" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.length === 0 ? (
              <TableRow>
                <TableCell colSpan={editable ? 7 : 6} className="text-muted-foreground h-20 text-center">
                  {t("No lines yet.")}
                </TableCell>
              </TableRow>
            ) : null}
            {lines.map((line, index) => {
              const item = line.itemId ? itemById.get(line.itemId) : undefined;
              return (
                <TableRow key={fieldIds[index]}>
                  <TableCell className="text-muted-foreground tabular-nums">{index + 1}</TableCell>
                  <TableCell>
                    {editable ? (
                      <ItemPicker
                        key={`${type}:${productionLine ?? ""}`}
                        value={line.itemId}
                        capability={VOUCHER_RULES[type].capability}
                        productionLine={productionLine ?? undefined}
                        excludeIds={lines.flatMap((other, otherIndex) =>
                          otherIndex !== index && other.itemId ? [other.itemId] : [],
                        )}
                        onChange={(picked) => onPatchLine(index, { itemId: picked._id })}
                      />
                    ) : null}
                    {!editable ? (
                      <span>
                        <span className="font-medium">{item?.code}</span>
                        <span className="text-muted-foreground"> · {item?.name}</span>
                        {item?.spec ? <span className="text-muted-foreground"> · {item.spec}</span> : null}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>{item?.unit}</TableCell>
                  <TableCell className="text-right">
                    {editable ? (
                      <QtyInput value={line.quantity} onChange={(value) => onPatchLine(index, { quantity: value })} />
                    ) : (
                      <span className="font-medium tabular-nums">{formatQty(line.quantity)}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {editable ? (
                      <Input
                        value={line.note}
                        maxLength={300}
                        onChange={(event) => onPatchLine(index, { note: event.target.value })}
                      />
                    ) : (
                      <span className="text-muted-foreground">{line.note}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {editable ? (
                      <VoucherRemarkInput
                        index={index}
                        text={line.remarkText}
                        unit={line.remarkUnit}
                        onTextChange={(remarkText) => onPatchLine(index, { remarkText })}
                        onUnitChange={(remarkUnit) => onPatchLine(index, { remarkUnit })}
                      />
                    ) : (
                      <span className="text-muted-foreground">{formatVoucherRemark(line)}</span>
                    )}
                  </TableCell>
                  {editable ? (
                    <TableCell>
                      <Button
                        variant="destructive"
                        size="icon-sm"
                        aria-label={t("Delete line")}
                        onClick={() => onRemoveLine(index)}
                      >
                        <Trash2 />
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

"use client";

import { useState } from "react";

import { Calculator, Download } from "lucide-react";
import { toast } from "sonner";

import { tableClass } from "@/app/(main)/dashboard/_components/wms/page-card";
import { QtyInput } from "@/app/(main)/dashboard/_components/wms/qty-input";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { unwrapAs } from "@/lib/wms/action-client";
import { isQuantityValidForUnit } from "@/lib/wms/constants";
import { downloadExcel } from "@/lib/wms/excel";
import { formatQty } from "@/lib/wms/format";
import type { BomRequirementsDTO } from "@/lib/wms/types";
import { explodePreviewAction } from "@/server/actions/boms";

/** Total raw-material requirement for N finished products, using the ACTIVE BOM (all levels merged) */
export function BomExplodePanel({
  outputItemId,
  outputItemCode,
  outputItemUnit,
}: {
  outputItemId: string;
  outputItemCode: string;
  outputItemUnit?: string;
}) {
  const t = useT();
  const [quantity, setQuantity] = useState("100");
  const [result, setResult] = useState<BomRequirementsDTO | null>(null);
  const [busy, setBusy] = useState(false);

  async function calculate() {
    if (outputItemUnit && !isQuantityValidForUnit(quantity, outputItemUnit)) {
      toast.error(t("Quantity has more decimal places than allowed"));
      return;
    }
    setBusy(true);
    setResult(await unwrapAs<BomRequirementsDTO>(explodePreviewAction(outputItemId, quantity)));
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 px-4">
        <Field className="w-44">
          <FieldLabel htmlFor="explode-qty">
            {t("Quantity")} {outputItemCode}
          </FieldLabel>
          <QtyInput id="explode-qty" value={quantity} onChange={setQuantity} />
        </Field>
        <Button onClick={() => void calculate()} disabled={busy || quantity === "" || Number(quantity) <= 0}>
          <Calculator /> {t("Calculate requirement")}
        </Button>
        {result ? (
          <Button
            variant="outline"
            onClick={() =>
              void downloadExcel(
                `nhu-cau-${outputItemCode}.xlsx`,
                [t("Code"), t("Name"), t("Spec"), t("UoM"), t("Requirement per BOM"), t("Rounded up")],
                result.components.map((l) => [
                  l.itemCode,
                  l.itemName,
                  l.itemSpec ?? "",
                  l.unit,
                  l.normQuantity,
                  l.quantity,
                ]),
              )
            }
          >
            <Download /> {t("Export Excel")}
          </Button>
        ) : null}
      </div>
      <FieldDescription className="px-4">
        {t(
          "Uses the active BOM, expands every level down to raw materials and merges codes that repeat across branches.",
        )}
      </FieldDescription>

      {result ? (
        <Table className={tableClass}>
          <TableHeader className="[&_tr]:border-t">
            <TableRow>
              <TableHead>{t("Code")}</TableHead>
              <TableHead>{t("Name")}</TableHead>
              <TableHead>{t("Spec")}</TableHead>
              <TableHead>{t("UoM")}</TableHead>
              <TableHead className="text-right">{t("Per BOM")}</TableHead>
              <TableHead className="text-right">{t("Rounded up")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.components.map((line) => (
              <TableRow key={line.itemId}>
                <TableCell className="font-medium">{line.itemCode}</TableCell>
                <TableCell>{line.itemName}</TableCell>
                <TableCell>{line.itemSpec ?? "-"}</TableCell>
                <TableCell>{line.unit}</TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(line.normQuantity)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatQty(line.quantity)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </div>
  );
}

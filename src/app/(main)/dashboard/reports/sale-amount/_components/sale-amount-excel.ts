import ExcelJS from "exceljs";

import type { TFunction } from "@/lib/i18n/translate";
import { SALE_PRODUCTION_LINES, type SaleProductionLine } from "@/lib/wms/constants";
import { toYmd } from "@/lib/wms/format";
import { getSaleAmountTotals, type SaleVatRate } from "@/lib/wms/sale-amount";
import type { SaleAmountReport } from "@/lib/wms/types";

const quantityFormat = "#,##0.##########";
const priceFormat = "#,##0.00";
const excelDate = (value: string) => toYmd(value).split("-").reverse().join("/");

export async function downloadSaleAmountExcel(
  reports: Record<SaleProductionLine, SaleAmountReport>,
  from: string,
  to: string,
  vatRate: SaleVatRate,
  t: TFunction,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Studio Admin";
  workbook.created = new Date();

  for (const productionLine of SALE_PRODUCTION_LINES) {
    const report = reports[productionLine.name];
    const lastColumn = 6 + report.deliveries.length;
    const worksheet = workbook.addWorksheet(productionLine.sheetName);
    worksheet.views = [{ state: "frozen", ySplit: 5, xSplit: 3 }];
    worksheet.columns = [
      { width: 14 },
      { width: 30 },
      { width: 20 },
      ...report.deliveries.map(() => ({ width: 18 })),
      { width: 16 },
      { width: 16 },
      { width: 18 },
    ];

    worksheet.addRow([`${t("Sale Amount")} - ${productionLine.name}`]);
    worksheet.mergeCells(1, 1, 1, lastColumn);
    worksheet.getRow(1).font = { bold: true, size: 16 };
    worksheet.addRow([t("Period"), `${from} - ${to}`]);
    worksheet.mergeCells(2, 2, 2, lastColumn);
    worksheet.addRow([]);

    const voucherHeader = worksheet.addRow([
      t("Code"),
      t("Part name"),
      t("Spec"),
      ...report.deliveries.map((delivery) => delivery.number),
      t("Total quantity"),
      t("Price (VND)"),
      t("Amount (VND)"),
    ]);
    const dateHeader = worksheet.addRow([
      "",
      "",
      "",
      ...report.deliveries.map((delivery) => excelDate(delivery.date)),
      "",
      "",
      "",
    ]);
    for (const row of [voucherHeader, dateHeader]) {
      row.font = { bold: true };
      row.alignment = {
        vertical: "middle",
        horizontal: "center",
        wrapText: true,
      };
    }
    worksheet.mergeCells(4, 1, 5, 1);
    worksheet.mergeCells(4, 2, 5, 2);
    worksheet.mergeCells(4, 3, 5, 3);
    worksheet.mergeCells(4, lastColumn - 2, 5, lastColumn - 2);
    worksheet.mergeCells(4, lastColumn - 1, 5, lastColumn - 1);
    worksheet.mergeCells(4, lastColumn, 5, lastColumn);

    for (const row of report.rows) {
      worksheet.addRow([
        row.code,
        row.name,
        row.spec ?? "",
        ...report.deliveries.map((delivery) =>
          row.quantities[delivery.id] === undefined ? null : Number(row.quantities[delivery.id]),
        ),
        Number(row.totalQuantity),
        row.price === null ? null : Number(row.price),
        row.amount === null ? null : Number(row.amount),
      ]);
    }

    if (report.rows.length === 0) {
      worksheet.addRow([t("No finished products were issued in this period.")]);
      worksheet.mergeCells(6, 1, 6, lastColumn);
    }

    for (let row = 6; row <= worksheet.rowCount; row++) {
      for (let column = 4; column <= lastColumn - 2; column++) {
        worksheet.getRow(row).getCell(column).numFmt = quantityFormat;
      }
      for (let column = lastColumn - 1; column <= lastColumn; column++) {
        worksheet.getRow(row).getCell(column).numFmt = priceFormat;
      }
    }

    if (report.rows.length > 0) {
      const totals = getSaleAmountTotals(report, vatRate);
      const subTotalRow = worksheet.addRow([
        t("SUB TOTAL"),
        ...Array.from({ length: lastColumn - 2 }, () => ""),
        Number(totals.subTotal),
      ]);
      worksheet.mergeCells(subTotalRow.number, 1, subTotalRow.number, lastColumn - 1);
      const subTotalCell = subTotalRow.getCell(lastColumn);
      subTotalCell.value = {
        formula: `SUM(${subTotalCell.address.replace(String(subTotalRow.number), "6")}:${subTotalCell.address.replace(
          String(subTotalRow.number),
          String(subTotalRow.number - 1),
        )})`,
        result: Number(totals.subTotal),
      };

      const vatRow = worksheet.addRow([
        t("VAT"),
        ...Array.from({ length: lastColumn - 3 }, () => ""),
        vatRate / 100,
        Number(totals.vat),
      ]);
      worksheet.mergeCells(vatRow.number, 1, vatRow.number, lastColumn - 2);
      vatRow.getCell(lastColumn - 1).numFmt = "0%";
      vatRow.getCell(lastColumn - 1).dataValidation = {
        type: "list",
        allowBlank: false,
        formulae: ['"0%,5%,8%,10%"'],
      };
      vatRow.getCell(lastColumn).numFmt = priceFormat;
      vatRow.getCell(lastColumn).value = {
        formula: `${subTotalCell.address}*${vatRow.getCell(lastColumn - 1).address}`,
        result: Number(totals.vat),
      };

      const grandTotalRow = worksheet.addRow([
        t("G TOTAL"),
        "",
        "",
        ...report.deliveries.map((delivery) => Number(totals.quantities[delivery.id])),
        Number(totals.totalQuantity),
        "",
        Number(totals.grandTotal),
      ]);
      worksheet.mergeCells(grandTotalRow.number, 1, grandTotalRow.number, 3);
      for (let column = 4; column <= lastColumn - 2; column++) {
        const cell = grandTotalRow.getCell(column);
        cell.value = {
          formula: `SUM(${cell.address.replace(String(grandTotalRow.number), "6")}:${cell.address.replace(
            String(grandTotalRow.number),
            String(subTotalRow.number - 1),
          )})`,
          result: Number(cell.value),
        };
      }
      grandTotalRow.getCell(lastColumn).value = {
        formula: `${subTotalCell.address}+${vatRow.getCell(lastColumn).address}`,
        result: Number(totals.grandTotal),
      };
      for (let row = subTotalRow.number; row <= worksheet.rowCount; row++) {
        worksheet.getRow(row).font = { bold: true };
        worksheet.getRow(row).getCell(lastColumn).numFmt = priceFormat;
      }
      for (let column = 4; column <= lastColumn - 2; column++) {
        grandTotalRow.getCell(column).numFmt = quantityFormat;
      }
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([new Uint8Array(buffer)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `sale-amount_${from}_${to}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

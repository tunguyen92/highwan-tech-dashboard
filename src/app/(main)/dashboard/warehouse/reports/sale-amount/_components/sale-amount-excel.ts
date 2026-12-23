import ExcelJS from "exceljs";

import { SALE_PRODUCTION_LINES, type SaleProductionLine } from "@/lib/wms/constants";
import { saleAmountPeriodRange, toYmd } from "@/lib/wms/format";
import { getSaleAmountTotals, type SaleVatRate } from "@/lib/wms/sale-amount";
import type { SaleAmountReport } from "@/lib/wms/types";

const DELIVERY_START_COLUMN = 3;
const TEMPLATE_DELIVERY_COLUMNS = 15;
const DATA_START_ROW = 19;

type TemplateWorksheetModel = ExcelJS.Worksheet["model"] & {
  mergeCells?: string[];
  merges: string[];
};

function columnName(column: number) {
  let name = "";
  let current = column;

  while (current > 0) {
    const remainder = (current - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    current = Math.floor((current - 1) / 26);
  }

  return name;
}

function parseCellReference(reference: string) {
  const match = /^([A-Z]+)(\d+)$/.exec(reference);
  if (!match) throw new Error(`Invalid Excel cell reference: ${reference}`);

  let column = 0;
  for (const character of match[1]) {
    column = column * 26 + character.charCodeAt(0) - 64;
  }

  return { column, row: Number(match[2]) };
}

function parseRange(range: string) {
  const [start, end] = range.split(":");
  if (!end) throw new Error(`Invalid Excel range: ${range}`);

  return { start: parseCellReference(start), end: parseCellReference(end) };
}

function formatRange(start: { column: number; row: number }, end: { column: number; row: number }) {
  return `${columnName(start.column)}${start.row}:${columnName(end.column)}${end.row}`;
}

function getMergedRanges(worksheet: ExcelJS.Worksheet) {
  return [...(worksheet.model as TemplateWorksheetModel).merges];
}

function cloneWorksheetModel(model: TemplateWorksheetModel, name: string): TemplateWorksheetModel {
  const cloned = structuredClone(model);
  cloned.name = name;
  cloned.mergeCells = cloned.merges;
  return cloned;
}

function copyWorksheetBorders(source: ExcelJS.Worksheet, target: ExcelJS.Worksheet) {
  for (let row = 1; row <= source.rowCount; row++) {
    for (let column = 1; column <= source.columnCount; column++) {
      const border = source.getCell(row, column).border;
      if (border && Object.keys(border).length > 0) {
        target.getCell(row, column).border = structuredClone(border);
      }
    }
  }
}

function unmergeRanges(worksheet: ExcelJS.Worksheet, ranges: string[]) {
  for (const range of ranges) worksheet.unMergeCells(range);
}

function mergeRanges(worksheet: ExcelJS.Worksheet, ranges: string[]) {
  for (const range of ranges) worksheet.mergeCells(range);
}

function shiftRangesForColumnInsertion(ranges: string[], insertionColumn: number, count: number) {
  return ranges.map((range) => {
    const { start, end } = parseRange(range);

    if (start.column >= insertionColumn) {
      start.column += count;
      end.column += count;
    } else if (end.column >= insertionColumn) {
      end.column += count;
    } else if (start.row === 16 && start.column === DELIVERY_START_COLUMN && end.column === 17) {
      end.column += count;
    }

    return formatRange(start, end);
  });
}

function shiftRangesForRowInsertion(ranges: string[], insertionRow: number, count: number) {
  return ranges.map((range) => {
    const { start, end } = parseRange(range);

    if (start.row >= insertionRow) {
      start.row += count;
      end.row += count;
    } else if (end.row >= insertionRow) {
      end.row += count;
    }

    return formatRange(start, end);
  });
}

function extendDeliveryColumns(worksheet: ExcelJS.Worksheet, deliveryColumnCount: number) {
  const extraColumns = deliveryColumnCount - TEMPLATE_DELIVERY_COLUMNS;
  if (extraColumns <= 0) return;

  const merges = getMergedRanges(worksheet);
  unmergeRanges(worksheet, merges);
  worksheet.spliceColumns(
    DELIVERY_START_COLUMN + TEMPLATE_DELIVERY_COLUMNS,
    0,
    ...Array.from({ length: extraColumns }, () => []),
  );

  const sourceColumn = DELIVERY_START_COLUMN + TEMPLATE_DELIVERY_COLUMNS - 1;
  for (let offset = 0; offset < extraColumns; offset++) {
    const column = sourceColumn + offset + 1;
    worksheet.getColumn(column).width = worksheet.getColumn(sourceColumn).width;
    for (let row = 1; row <= worksheet.rowCount; row++) {
      worksheet.getCell(row, column).style = worksheet.getCell(row, sourceColumn).style;
    }
  }

  mergeRanges(
    worksheet,
    shiftRangesForColumnInsertion(merges, DELIVERY_START_COLUMN + TEMPLATE_DELIVERY_COLUMNS, extraColumns),
  );
}

function ensureDataRows(worksheet: ExcelJS.Worksheet, requiredRows: number) {
  const totalRow = findRow(worksheet, 1, (value) => value === "Total");
  const existingRows = totalRow - DATA_START_ROW;
  const extraRows = requiredRows - existingRows;
  if (extraRows <= 0) return;

  const merges = getMergedRanges(worksheet);
  unmergeRanges(worksheet, merges);
  worksheet.duplicateRow(totalRow - 1, extraRows, true);
  mergeRanges(worksheet, shiftRangesForRowInsertion(merges, totalRow, extraRows));
}

function findRow(worksheet: ExcelJS.Worksheet, column: number, predicate: (value: string) => boolean) {
  for (let row = 1; row <= worksheet.rowCount; row++) {
    const value = worksheet.getCell(row, column).value;
    if (typeof value === "string" && predicate(value.trim())) return row;
  }

  throw new Error("The sale amount template is missing a required row.");
}

function findRowContaining(worksheet: ExcelJS.Worksheet, text: string) {
  for (let row = 1; row <= worksheet.rowCount; row++) {
    let found = false;
    worksheet.getRow(row).eachCell((cell) => {
      if (typeof cell.value === "string" && cell.value.includes(text)) found = true;
    });
    if (found) return row;
  }

  throw new Error(`The sale amount template is missing "${text}".`);
}

function formatTemplateDate(value: string) {
  return value.split("-").reverse().join("/");
}

function replaceTemplateMonthYear(value: ExcelJS.CellValue, period: string, address: string) {
  if (typeof value !== "string") throw new Error(`The sale amount template is missing text in ${address}.`);

  const [, year, month] = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period) ?? [];
  if (!year || !month) throw new Error("Invalid sale amount period.");

  const datePattern = /(ngày\s+\d+\s+tháng\s+)\d+(\s+năm\s+)\d+/i;
  if (!datePattern.test(value)) throw new Error(`The sale amount template date in ${address} is invalid.`);
  return value.replace(datePattern, `$1${Number(month)}$2${year}`);
}

function excelDate(value: string) {
  const [year, month, day] = toYmd(value).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function sumFormula(column: number, firstRow: number, lastRow: number) {
  const letter = columnName(column);
  return `SUM(${letter}${firstRow}:${letter}${lastRow})`;
}

function populateWorksheet(
  worksheet: ExcelJS.Worksheet,
  report: SaleAmountReport,
  period: string,
  vatRate: SaleVatRate,
  documentNumber: string,
) {
  const deliveryColumnCount = Math.max(TEMPLATE_DELIVERY_COLUMNS, report.deliveries.length);
  extendDeliveryColumns(worksheet, deliveryColumnCount);
  ensureDataRows(worksheet, report.rows.length);

  const totalRow = findRow(worksheet, 1, (value) => value === "Total");
  const vatRow = findRowContaining(worksheet, "VAT:");
  const grandTotalRow = findRowContaining(worksheet, "G. TOTAL:");
  const dataEndRow = totalRow - 1;
  const totalQuantityColumn = DELIVERY_START_COLUMN + deliveryColumnCount;
  const priceColumn = totalQuantityColumn + 1;
  const amountColumn = priceColumn + 1;

  const { from, displayTo } = saleAmountPeriodRange(period, toYmd(new Date()));
  worksheet.getCell("A2").value = ` Số:\u00a0${documentNumber}`;
  worksheet.getCell("A4").value = replaceTemplateMonthYear(worksheet.getCell("A4").value, period, "A4");
  worksheet.getCell("A14").value =
    `Đối chiếu công nợ từ ngày ${formatTemplateDate(from)} đến ngày ${formatTemplateDate(displayTo)} cụ thể như sau:`;
  const signatureDateRow = findRow(worksheet, 1, (value) => value.startsWith("Đồng Nai, ngày"));
  worksheet.getCell(signatureDateRow, 1).value = replaceTemplateMonthYear(
    worksheet.getCell(signatureDateRow, 1).value,
    period,
    worksheet.getCell(signatureDateRow, 1).address,
  );

  for (let offset = 0; offset < deliveryColumnCount; offset++) {
    const column = DELIVERY_START_COLUMN + offset;
    const delivery = report.deliveries[offset];
    worksheet.getCell(17, column).value = delivery?.number ?? null;
    worksheet.getCell(18, column).value = delivery ? excelDate(delivery.date) : null;
  }

  for (let row = DATA_START_ROW; row <= dataEndRow; row++) {
    for (let column = 1; column <= amountColumn; column++) {
      worksheet.getCell(row, column).value = null;
    }
  }

  for (const [index, row] of report.rows.entries()) {
    const rowNumber = DATA_START_ROW + index;
    worksheet.getCell(rowNumber, 1).value = row.code;
    worksheet.getCell(rowNumber, 2).value = row.name;
    for (let deliveryIndex = 0; deliveryIndex < report.deliveries.length; deliveryIndex++) {
      const delivery = report.deliveries[deliveryIndex];
      const quantity = row.quantities[delivery.id];
      worksheet.getCell(rowNumber, DELIVERY_START_COLUMN + deliveryIndex).value =
        quantity === undefined ? null : Number(quantity);
    }
    worksheet.getCell(rowNumber, totalQuantityColumn).value = Number(row.totalQuantity);
    worksheet.getCell(rowNumber, priceColumn).value = row.price === null ? null : Number(row.price);
    worksheet.getCell(rowNumber, amountColumn).value = row.amount === null ? null : Number(row.amount);
  }

  const totals = getSaleAmountTotals(report, vatRate);
  const totalLabel = worksheet.getCell(totalRow, 1);
  totalLabel.value = "Total";

  for (let offset = 0; offset < deliveryColumnCount; offset++) {
    const delivery = report.deliveries[offset];
    const column = DELIVERY_START_COLUMN + offset;
    const cell = worksheet.getCell(totalRow, column);
    const result = delivery ? Number(totals.quantities[delivery.id] ?? 0) : 0;
    cell.value = {
      formula: sumFormula(column, DATA_START_ROW, dataEndRow),
      result,
    };
  }

  const totalQuantityCell = worksheet.getCell(totalRow, totalQuantityColumn);
  totalQuantityCell.value = {
    formula: sumFormula(totalQuantityColumn, DATA_START_ROW, dataEndRow),
    result: Number(totals.totalQuantity),
  };
  const subtotalCell = worksheet.getCell(totalRow, amountColumn);
  subtotalCell.value = {
    formula: sumFormula(amountColumn, DATA_START_ROW, dataEndRow),
    result: Number(totals.subTotal),
  };

  worksheet.getCell(vatRow, totalQuantityColumn).value = `${vatRate}% VAT:`;
  worksheet.getCell(vatRow, amountColumn).value = {
    formula: `${subtotalCell.address}*${vatRate / 100}`,
    result: Number(totals.vat),
  };
  worksheet.getCell(grandTotalRow, totalQuantityColumn).value = "G. TOTAL:";
  worksheet.getCell(grandTotalRow, amountColumn).value = {
    formula: `${subtotalCell.address}+${worksheet.getCell(vatRow, amountColumn).address}`,
    result: Number(totals.grandTotal),
  };
}

export async function downloadSaleAmountExcel(
  reports: Record<SaleProductionLine, SaleAmountReport>,
  period: string,
  vatRate: SaleVatRate,
  documentNumber: string,
) {
  const response = await fetch("/documents/sale-amount-template.xlsx");
  if (!response.ok) throw new Error("The sale amount template could not be loaded.");

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.arrayBuffer());

  const templateWorksheet = workbook.getWorksheet(1);
  if (!templateWorksheet) throw new Error("Worksheet missing from sale amount template.");

  templateWorksheet.name = SALE_PRODUCTION_LINES[0].sheetName;
  const templateModel = templateWorksheet.model as TemplateWorksheetModel;

  for (let index = 1; index < SALE_PRODUCTION_LINES.length; index++) {
    const productionLine = SALE_PRODUCTION_LINES[index];
    const worksheet = workbook.addWorksheet(`template-${index}`);
    worksheet.model = cloneWorksheetModel(templateModel, productionLine.sheetName);
    copyWorksheetBorders(templateWorksheet, worksheet);
  }

  for (const productionLine of SALE_PRODUCTION_LINES) {
    const worksheet = workbook.getWorksheet(productionLine.sheetName);
    if (!worksheet) throw new Error(`Worksheet missing for ${productionLine.name}.`);
    populateWorksheet(worksheet, reports[productionLine.name], period, vatRate, documentNumber);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([new Uint8Array(buffer)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `sale-amount_${period}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

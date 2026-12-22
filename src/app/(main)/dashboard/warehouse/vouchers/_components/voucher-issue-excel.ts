import ExcelJS from "exceljs";

import { VOUCHER_ISSUE_REASONS, type VoucherIssueReason } from "@/lib/wms/constants";
import { formatQty } from "@/lib/wms/format";

import { formatVoucherDate, formatVoucherRemark, getVoucherPaperTotals, type PaperLine } from "./voucher-paper";

export function createVoucherIssueWorkbook({
  documentNumber,
  date,
  issueReason,
  lines,
}: {
  documentNumber: string;
  date: string;
  issueReason: VoucherIssueReason;
  lines: PaperLine[];
}) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Phieu xuat kho", {
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.59, right: 0.59, top: 0.59, bottom: 0.59, header: 0, footer: 0 },
    },
  });
  sheet.columns = Array.from({ length: 20 }, () => ({ width: 5 }));
  const border: Partial<ExcelJS.Borders> = {
    top: { style: "thin" },
    left: { style: "thin" },
    bottom: { style: "thin" },
    right: { style: "thin" },
  };
  const merge = (
    firstRow: number,
    firstColumn: number,
    lastRow: number,
    lastColumn: number,
    value: string | number,
    options: { bold?: boolean; align?: "left" | "center" | "right"; bordered?: boolean; size?: number } = {},
  ) => {
    sheet.mergeCells(firstRow, firstColumn, lastRow, lastColumn);
    const cell = sheet.getCell(firstRow, firstColumn);
    cell.value = value;
    cell.font = { name: "Arial", size: options.size ?? 10, bold: options.bold };
    cell.alignment = { vertical: "middle", horizontal: options.align ?? "center", wrapText: true };
    if (options.bordered) cell.border = border;
  };
  const box = (row: number, start: number, end: number, value: string | number, bold = false) =>
    merge(row, start, row, end, value, { bordered: true, bold });

  merge(1, 1, 1, 20, "DELIVERY NOTE", { bold: true, size: 16 });
  sheet.getRow(1).height = 28;
  merge(2, 1, 2, 20, `Số: ${documentNumber}`);
  sheet.getRow(2).height = 22;
  sheet.getRow(3).height = 8;
  merge(4, 1, 4, 5, "Bộ phận sản xuất", { bordered: true, bold: true, align: "left" });
  merge(4, 6, 4, 20, "CÔNG TY TNHH HIGHWAN TECH VIETNAM", {
    bordered: true,
    bold: true,
    align: "left",
  });
  sheet.getRow(4).height = 23;
  merge(5, 1, 5, 5, "Địa chỉ nhận hàng /ATTN", { bordered: true, bold: true, align: "left" });
  merge(
    5,
    6,
    5,
    16,
    "Company: DK SUNGSHIN\nAdd: No 04, Nhon Trach 3 IZ, Hiep Phuoc town, Nhon Trach District, Dong Nai Prov.",
    { bordered: true, align: "left" },
  );
  merge(5, 17, 5, 20, "Tel: Ms. Giang\n0933935878", { bordered: true, align: "left" });
  sheet.getRow(5).height = 45;
  merge(6, 1, 6, 5, "Lý do xuất kho:", { bordered: true, bold: true, align: "left" });
  box(6, 6, 20, VOUCHER_ISSUE_REASONS[issueReason]);
  sheet.getRow(6).height = 23;
  sheet.getRow(7).height = 8;

  merge(8, 1, 9, 2, "No.", { bordered: true, bold: true });
  merge(8, 3, 9, 6, "CODE", { bordered: true, bold: true });
  merge(8, 7, 9, 12, "PART NAME", { bordered: true, bold: true });
  box(8, 13, 16, "QUANTITY", true);
  merge(8, 17, 9, 20, "REMARK\n(BOX / BAG)", { bordered: true, bold: true });
  const { units, unitLabel, total } = getVoucherPaperTotals(lines);
  box(9, 13, 16, unitLabel, true);
  sheet.getRow(8).height = 22;
  sheet.getRow(9).height = 20;

  lines.forEach((line, index) => {
    const row = index + 10;
    const name = [line.item?.name, line.item?.spec].filter(Boolean).join("\n");
    const quantity = `${formatQty(line.quantity)}${units.length > 1 && line.item?.unit ? ` ${line.item.unit}` : ""}`;
    box(row, 1, 2, index + 1);
    box(row, 3, 6, line.item?.code ?? "");
    box(row, 7, 12, name);
    merge(row, 13, row, 16, quantity, { bordered: true, align: "right" });
    box(row, 17, 20, formatVoucherRemark(line));
    const estimatedLines = Math.max(
      1,
      name.split("\n").reduce((count, part) => count + Math.max(1, Math.ceil(part.length / 28)), 0),
      Math.ceil((line.item?.code?.length ?? 0) / 18),
      Math.ceil(formatVoucherRemark(line).length / 18),
      Math.ceil(quantity.length / 18),
    );
    sheet.getRow(row).height = Math.max(25, estimatedLines * 15);
  });

  const totalRow = lines.length + 10;
  box(totalRow, 1, 6, "TOTAL", true);
  box(totalRow, 7, 12, "", true);
  merge(totalRow, 13, totalRow, 16, formatQty(total), { bordered: true, bold: true, align: "right" });
  box(totalRow, 17, 20, "", true);
  sheet.getRow(totalRow).height = 25;

  merge(totalRow + 1, 1, totalRow + 1, 20, formatVoucherDate(date), { align: "right" });
  sheet.getRow(totalRow + 1).height = 28;
  const signatures = [
    "Người lập phiếu\n(Prepared by)",
    "Thủ kho\n(Store keeper)",
    "Quản lý sản xuất\n(Production Manager)",
    "Người nhận\n(Receiver)",
  ];
  signatures.forEach((signature, index) => {
    merge(totalRow + 2, index * 5 + 1, totalRow + 2, index * 5 + 5, signature);
  });
  sheet.getRow(totalRow + 2).height = 32;
  sheet.getRow(totalRow + 3).height = 70;
  sheet.pageSetup.printArea = `A1:T${totalRow + 3}`;
  return workbook;
}

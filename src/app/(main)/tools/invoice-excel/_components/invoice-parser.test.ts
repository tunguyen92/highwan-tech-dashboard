import type { TextItem } from "pdfjs-dist/types/src/display/api";

import { parseInvoice } from "./invoice-parser";
import assert from "node:assert/strict";
import test from "node:test";

function item(str: string, x: number, y: number, width = 10): TextItem {
  return { str, dir: "ltr", transform: [1, 0, 0, 1, x, y], width, height: 10, fontName: "test", hasEOL: false };
}

test("extracts a multiline first item and the final totals across tax rates", () => {
  const invoice = parseInvoice("Seller-0317253867-00004261.pdf", [
    [
      item("Ngày (Date) 15 tháng (month) 10 năm (year) 2026", 20, 200),
      item("STT", 10, 180),
      item("Tên hàng hóa, dịch vụ", 50, 180),
      item("Đơn vị", 200, 180),
      item("1", 15, 170),
      item("2", 100, 170),
      item("3", 205, 170),
      item("Tên hàng", 40, 155),
      item("1", 15, 150),
      item("tiếp theo", 40, 150),
      item("Cái", 200, 150),
      item("1", 240, 150),
      item("8%", 300, 150),
      item("phần cuối", 40, 145),
      item("Hàng tiếp theo", 40, 135),
      item("2", 15, 130),
      item("Cái", 200, 130),
      item("1", 240, 130),
      item("10%", 300, 130),
      item("Tổng cộng:", 20, 100),
      item("351.852", 200, 100),
      item("28.148", 260, 100),
      item("380.000", 320, 100),
    ],
  ]);
  assert.equal(invoice.invoiceNumber, "00004261");
  assert.equal(invoice.taxId, "0317253867");
  assert.equal(invoice.date, "15/10/2026");
  assert.equal(invoice.description, "Tên hàng tiếp theo phần cuối");
  assert.equal(invoice.taxRates, "8%, 10%");
  assert.equal(invoice.beforeTax, "351852");
  assert.equal(invoice.tax, "28148");
  assert.equal(invoice.total, "380000");
});

test("preserves non-taxable rates and leaves absent tax amounts blank", () => {
  const invoice = parseInvoice("Seller-0301444626025-85814.pdf", [
    [
      item("Ngày 22 tháng 10 năm 2026", 10, 200),
      item("Cộng tiền hàng:", 10, 100),
      item("500.000", 300, 100),
      item("Thuế suất GTGT: KKKNT", 10, 90),
      item("Tiền thuế GTGT:", 200, 90),
      item("Tổng cộng tiền thanh toán:", 10, 80),
      item("500.000", 300, 80),
    ],
  ]);
  assert.equal(invoice.taxRates, "KKKNT");
  assert.equal(invoice.beforeTax, "500000");
  assert.equal(invoice.tax, "");
  assert.equal(invoice.total, "500000");
});

test("reports a PDF with no extractable text", () => {
  const invoice = parseInvoice("unknown.pdf", [[]]);
  assert.equal(invoice.error, "No readable text in this PDF.");
  assert.equal(invoice.seller, "");
  assert.equal(invoice.total, "");
});

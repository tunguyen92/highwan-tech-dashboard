import Decimal from "decimal.js";

import type { SaleAmountReport } from "./types";

export const SALE_VAT_RATES = [0, 5, 8, 10] as const;
export type SaleVatRate = (typeof SALE_VAT_RATES)[number];

const TotalDecimal = Decimal.clone({ precision: 150 });

export function getSaleAmountTotals(report: SaleAmountReport, vatRate: SaleVatRate) {
  const quantities = Object.fromEntries(
    report.deliveries.map((delivery) => [
      delivery.id,
      report.rows.reduce((sum, row) => sum.plus(row.quantities[delivery.id] ?? "0"), new TotalDecimal(0)).toString(),
    ]),
  );
  const totalQuantity = report.rows.reduce((sum, row) => sum.plus(row.totalQuantity), new TotalDecimal(0)).toString();
  const subTotal = report.rows
    .reduce((sum, row) => (row.amount === null ? sum : sum.plus(row.amount)), new TotalDecimal(0))
    .toString();
  const vat = new TotalDecimal(subTotal).times(vatRate).div(100).toString();
  const grandTotal = new TotalDecimal(subTotal).minus(vat).toString();

  return { quantities, totalQuantity, subTotal, vat, grandTotal };
}

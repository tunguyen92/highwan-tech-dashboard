"use server";

import { saleAmountPeriodRange } from "@/lib/wms/format";
import { run } from "@/server/lib/action";
import { getOverview } from "@/server/lib/overview";
import {
  getCurrentStock,
  getCurrentStockPage,
  getMonthlyReconciliation,
  getPurchaseSales,
  getStockCard,
  getStockSummary,
  vnDayStart,
} from "@/server/lib/reports";
import { getSaleAmount, getSaleAmounts, nextSaleAmountDocumentNumber } from "@/server/lib/sale-amount";
import {
  currentStockPageSchema,
  currentStockSchema,
  purchaseSalesSchema,
  reconciliationSchema,
  saleAmountExportSchema,
  saleAmountSchema,
  stockCardSchema,
  stockSummarySchema,
} from "@/server/lib/schemas";

const DAY_MS = 24 * 3600_000;

/** Inclusive "to" date from the UI becomes an exclusive upper bound (start of the next day, Vietnam time) */
const range = (from: string, to: string) => ({
  from: vnDayStart(from),
  to: new Date(vnDayStart(to).getTime() + DAY_MS),
});

export async function currentStockAction(input: unknown = {}) {
  return run("report:read", async () => getCurrentStock(currentStockSchema.parse(input)));
}

export async function currentStockPageAction(input: unknown = {}) {
  return run("report:read", async () => getCurrentStockPage(currentStockPageSchema.parse(input)));
}

export async function stockSummaryAction(input: unknown) {
  return run("report:read", async () => {
    const d = stockSummarySchema.parse(input);
    const r = range(d.from, d.to);
    return getStockSummary(r.from, r.to, d.type);
  });
}

export async function purchaseSalesAction(input: unknown) {
  return run("report:read", async () => {
    const d = purchaseSalesSchema.parse(input);
    const r = range(d.from, d.to);
    return getPurchaseSales(r.from, r.to);
  });
}

export async function saleAmountAction(input: unknown) {
  return run("sale-amount:read", async () => {
    const d = saleAmountSchema.parse(input);
    const periodRange = saleAmountPeriodRange(d.period);
    const r = range(periodRange.from, periodRange.to);
    return getSaleAmount(r.from, r.to, d.productionLine);
  });
}

export async function saleAmountExportAction(input: unknown) {
  return run("sale-amount:read", async () => {
    const d = saleAmountExportSchema.parse(input);
    const periodRange = saleAmountPeriodRange(d.period);
    const r = range(periodRange.from, periodRange.to);
    const reports = await getSaleAmounts(r.from, r.to);
    const documentNumber = await nextSaleAmountDocumentNumber();
    return { reports, documentNumber };
  });
}

export async function reconciliationAction(input: unknown) {
  return run("report:read", async () => {
    const d = reconciliationSchema.parse(input);
    return getMonthlyReconciliation(d.period, d.tolerancePercent, d.onlyAbnormal);
  });
}

export async function stockCardAction(input: unknown) {
  return run("report:read", async () => {
    const d = stockCardSchema.parse(input);
    const r = range(d.from, d.to);
    return getStockCard(d.itemId, r.from, r.to);
  });
}

export async function overviewAction() {
  return run("overview:read", async () => getOverview());
}

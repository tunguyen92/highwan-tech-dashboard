import Decimal from "decimal.js";

import {
  SALE_PRODUCTION_LINE_NAMES,
  type SaleProductionLine,
  saleProductionLineFromVoucherNo,
  VOUCHER_STATUS,
  VOUCHER_TYPE,
} from "@/lib/wms/constants";
import type { SaleAmountReport } from "@/lib/wms/types";
import { Counter } from "@/server/models/counter";
import { Item } from "@/server/models/item";
import { Voucher } from "@/server/models/voucher";

import { vnPeriod } from "./decimal";
import { getItemPricesForReport } from "./item-price-service";
import { itemCapabilityQuery } from "./item-service";

const ReportDecimal = Decimal.clone({ precision: 150 });

export async function nextSaleAmountDocumentNumber(date = new Date()) {
  const period = vnPeriod(date);
  const vietnamDate = new Date(date.getTime() + 7 * 3600_000);
  const day = String(vietnamDate.getUTCDate()).padStart(2, "0");
  const counterId = `SALE-AMOUNT-${period}-${day}`;
  const update = { $inc: { seq: 1 } };

  const counter = await (async () => {
    try {
      return await Counter.findOneAndUpdate({ _id: counterId }, update, {
        upsert: true,
        returnDocument: "after",
      });
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
      return await Counter.findOneAndUpdate({ _id: counterId }, update, { returnDocument: "after" });
    }
  })();

  if (!counter) throw new Error("SALE_AMOUNT_COUNTER_NOT_FOUND");
  return `HW-${period.slice(5, 7)}${period.slice(0, 4)}-${String(counter.seq).padStart(2, "0")}`;
}

function emptyReport(productionLine: SaleProductionLine): SaleAmountReport {
  return {
    productionLine,
    productionLines: [...SALE_PRODUCTION_LINE_NAMES],
    deliveries: [],
    rows: [],
  };
}

function finalizeReport(report: SaleAmountReport) {
  report.rows.sort(
    (a, b) =>
      a.code.localeCompare(b.code) ||
      a.name.localeCompare(b.name) ||
      (a.price ?? "").localeCompare(b.price ?? "", undefined, { numeric: true }),
  );
  for (const row of report.rows) {
    if (row.price !== null) row.amount = new ReportDecimal(row.totalQuantity).times(row.price).toFixed();
  }
  return report;
}

export async function getSaleAmounts(from: Date, to: Date) {
  const reports = Object.fromEntries(SALE_PRODUCTION_LINE_NAMES.map((line) => [line, emptyReport(line)])) as Record<
    SaleProductionLine,
    SaleAmountReport
  >;
  const rowMaps = Object.fromEntries(
    SALE_PRODUCTION_LINE_NAMES.map((line) => [line, new Map<string, SaleAmountReport["rows"][number]>()]),
  ) as Record<SaleProductionLine, Map<string, SaleAmountReport["rows"][number]>>;

  const vouchers = await Voucher.find({
    type: VOUCHER_TYPE.EXPORT_PRODUCT,
    direction: "OUT",
    status: VOUCHER_STATUS.CONFIRMED,
    voucherDate: { $gte: from, $lt: to },
  })
    .sort({ voucherDate: 1, voucherNo: 1, _id: 1 })
    .lean();
  const itemIds = [...new Set(vouchers.flatMap((voucher) => voucher.lines.map((line) => line.itemId)))];
  const items = await Item.find({
    _id: { $in: itemIds },
    ...itemCapabilityQuery("sell"),
  })
    .select("code name spec price createdAt")
    .lean();
  const itemById = new Map(items.map((item) => [String(item._id), item]));
  const priceVersions = await getItemPricesForReport(items, to);

  for (const voucher of vouchers) {
    const displayNumber = voucher.documentNumber || voucher.voucherNo || String(voucher._id);
    const productionLine = saleProductionLineFromVoucherNo(voucher.documentNumber ?? "");
    if (!productionLine) continue;

    const productLines = voucher.lines.flatMap((line) => {
      const itemId = String(line.itemId);
      const item = itemById.get(itemId);
      return item ? [{ itemId, item, quantity: line.quantity }] : [];
    });
    if (productLines.length === 0) continue;

    const voucherId = String(voucher._id);
    const report = reports[productionLine];
    report.deliveries.push({
      id: voucherId,
      number: displayNumber,
      date: voucher.voucherDate.toISOString(),
    });

    for (const { itemId, item, quantity: voucherQuantity } of productLines) {
      const versions = priceVersions.get(itemId) ?? [];
      let historicalPrice: string | undefined;
      for (const version of versions) {
        if (version.effectiveFrom > voucher.voucherDate) break;
        historicalPrice = version.price;
      }
      const price = historicalPrice ?? (item.price == null ? null : new ReportDecimal(item.price.toString()).toFixed());
      const rowKey = `${itemId}:${price ?? "NO_PRICE"}`;
      const rows = rowMaps[productionLine];
      let row = rows.get(rowKey);
      if (!row) {
        row = {
          rowKey,
          itemId,
          code: item.code,
          name: item.name,
          spec: item.spec,
          quantities: {},
          totalQuantity: "0",
          price,
          amount: null,
        };
        rows.set(rowKey, row);
      }

      const quantity = new ReportDecimal(voucherQuantity.toString());
      row.quantities[voucherId] = new ReportDecimal(row.quantities[voucherId] ?? "0").plus(quantity).toString();
      row.totalQuantity = new ReportDecimal(row.totalQuantity).plus(quantity).toString();
    }
  }

  for (const productionLine of SALE_PRODUCTION_LINE_NAMES) {
    reports[productionLine].rows = [...rowMaps[productionLine].values()];
    finalizeReport(reports[productionLine]);
  }

  return reports;
}

export async function getSaleAmount(from: Date, to: Date, productionLine: SaleProductionLine) {
  return (await getSaleAmounts(from, to))[productionLine];
}

import Decimal from "decimal.js";
import { type PipelineStage, Types } from "mongoose";

import {
  DEFAULT_RECONCILIATION_TOLERANCE_PERCENT,
  type ItemCategory,
  itemHasCapability,
  VOUCHER_STATUS,
  VOUCHER_TYPE,
} from "@/lib/wms/constants";
import { BOM_STATUS, Bom } from "@/server/models/bom";
import { Item } from "@/server/models/item";
import { StockTransaction } from "@/server/models/stock-transaction";
import { Voucher } from "@/server/models/voucher";

import { vnPeriod } from "./decimal";
import { itemCapabilityQuery } from "./item-service";

const dec = (v: any) => new Decimal(v ? v.toString() : 0);

type CurrentStockFilter = { category?: ItemCategory; lowOnly: boolean; q?: string };
type CurrentStockAggregateRow = {
  _id: Types.ObjectId;
  code: string;
  name: string;
  spec?: string;
  productionLine?: string;
  unit: string;
  category: ItemCategory;
  onHand: Types.Decimal128;
  wipQuantity: Types.Decimal128;
  finalStock: Types.Decimal128;
  previousMonthOnHand: Types.Decimal128;
  minStock: Types.Decimal128;
  isLow: boolean;
};
type CurrentStockPageAggregation = {
  rows: CurrentStockAggregateRow[];
  total: { count: number }[];
  lowCount: { count: number }[];
};

function currentStockBaseStages(f: CurrentStockFilter): PipelineStage[] {
  const match: Record<string, unknown> = { isActive: true };
  if (f.category) match.category = f.category;
  if (f.q) {
    const re = new RegExp(f.q.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&"), "i");
    match.$or = [{ code: re }, { name: re }, { spec: re }];
  }

  const zero = { $toDecimal: 0 };
  const currentMonthStart = new Date(`${vnPeriod(new Date())}-01T00:00:00+07:00`);
  return [
    { $match: match },
    { $lookup: { from: "inventories", localField: "_id", foreignField: "itemId", as: "inv" } },
    {
      $lookup: {
        from: "stocktransactions",
        let: { targetItemId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [{ $eq: ["$itemId", "$$targetItemId"] }, { $lt: ["$businessDate", currentMonthStart] }],
              },
            },
          },
          { $group: { _id: null, onHand: { $sum: "$signedQuantity" } } },
        ],
        as: "previousStock",
      },
    },
    {
      $lookup: {
        from: "productionorders",
        let: { targetItemId: "$_id" },
        pipeline: [
          { $match: { status: { $in: ["RUNNING", "PAUSED"] } } },
          { $unwind: "$materials" },
          { $match: { $expr: { $eq: ["$materials.itemId", "$$targetItemId"] } } },
          {
            $group: {
              _id: null,
              wipQuantity: {
                $sum: {
                  $subtract: [
                    { $subtract: ["$materials.issuedQuantity", "$materials.returnedQuantity"] },
                    "$materials.consumedQuantity",
                  ],
                },
              },
            },
          },
        ],
        as: "wip",
      },
    },
    {
      $addFields: {
        onHand: { $ifNull: [{ $arrayElemAt: ["$inv.onHand", 0] }, zero] },
        wipQuantity: { $ifNull: [{ $arrayElemAt: ["$wip.wipQuantity", 0] }, zero] },
        previousMonthOnHand: { $ifNull: [{ $arrayElemAt: ["$previousStock.onHand", 0] }, zero] },
      },
    },
    {
      $addFields: {
        finalStock: { $add: [{ $add: ["$previousMonthOnHand", "$onHand"] }, "$wipQuantity"] },
      },
    },
    { $addFields: { isLow: { $lt: ["$finalStock", { $ifNull: ["$minStock", zero] }] } } },
  ];
}

function mapCurrentStockRows(rows: CurrentStockAggregateRow[]) {
  return rows.map((r) => ({
    itemId: String(r._id),
    code: r.code,
    name: r.name,
    spec: r.spec,
    productionLine: r.productionLine,
    unit: r.unit,
    category: r.category,
    onHand: dec(r.onHand).toString(),
    wipQuantity: dec(r.wipQuantity).toString(),
    finalStock: dec(r.finalStock).toString(),
    previousMonthOnHand: dec(r.previousMonthOnHand).toString(),
    minStock: dec(r.minStock).toString(),
    isLow: r.isLow,
  }));
}

/** Converts a "YYYY-MM-DD" date in Vietnam time to a UTC instant (00:00 Vietnam time) */
export const vnDayStart = (ymd: string) => new Date(`${ymd}T00:00:00+07:00`);

/**
 * Stock Summary (opening / in / out / closing) for [from, to)
 * Reversals (voucher cancellations) count in the period of cancellation: cancelling an export voucher shows up in the In column of that period.
 */
export async function getStockSummary(from: Date, to: Date, category?: ItemCategory) {
  const zero = { $toDecimal: 0 };
  const rows = await StockTransaction.aggregate([
    { $match: { businessDate: { $lt: to } } },
    {
      $group: {
        _id: "$itemId",
        opening: { $sum: { $cond: [{ $lt: ["$businessDate", from] }, "$signedQuantity", zero] } },
        inQty: {
          $sum: {
            $cond: [
              { $and: [{ $gte: ["$businessDate", from] }, { $gt: ["$signedQuantity", zero] }] },
              "$signedQuantity",
              zero,
            ],
          },
        },
        outQty: {
          $sum: {
            $cond: [
              { $and: [{ $gte: ["$businessDate", from] }, { $lt: ["$signedQuantity", zero] }] },
              { $multiply: ["$signedQuantity", -1] },
              zero,
            ],
          },
        },
        purchased: {
          $sum: {
            $cond: [
              {
                $and: [{ $gte: ["$businessDate", from] }, { $eq: ["$voucherType", "IMPORT_MATERIAL"] }],
              },
              "$signedQuantity",
              zero,
            ],
          },
        },
        sold: {
          $sum: {
            $cond: [
              {
                $and: [{ $gte: ["$businessDate", from] }, { $eq: ["$voucherType", "EXPORT_PRODUCT"] }],
              },
              { $multiply: ["$signedQuantity", -1] },
              zero,
            ],
          },
        },
        productionIssue: {
          $sum: {
            $cond: [
              {
                $and: [{ $gte: ["$businessDate", from] }, { $eq: ["$voucherType", "EXPORT_PROCESSING"] }],
              },
              { $multiply: ["$signedQuantity", -1] },
              zero,
            ],
          },
        },
        productionReturn: {
          $sum: {
            $cond: [
              {
                $and: [{ $gte: ["$businessDate", from] }, { $eq: ["$voucherType", "PRODUCTION_RETURN"] }],
              },
              "$signedQuantity",
              zero,
            ],
          },
        },
        productionReceipt: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $gte: ["$businessDate", from] },
                  { $eq: ["$voucherType", "PRODUCTION_RECEIPT"] },
                  { $gt: ["$signedQuantity", zero] },
                ],
              },
              "$signedQuantity",
              zero,
            ],
          },
        },
        otherIn: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $gte: ["$businessDate", from] },
                  { $eq: ["$voucherType", "IMPORT_OTHER"] },
                  { $gt: ["$signedQuantity", zero] },
                ],
              },
              "$signedQuantity",
              zero,
            ],
          },
        },
        otherOut: {
          $sum: {
            $cond: [
              {
                $and: [{ $gte: ["$businessDate", from] }, { $eq: ["$voucherType", "EXPORT_OTHER"] }],
              },
              { $multiply: ["$signedQuantity", -1] },
              zero,
            ],
          },
        },
      },
    },
    { $lookup: { from: "items", localField: "_id", foreignField: "_id", as: "item" } },
    { $unwind: "$item" },
    ...(category ? [{ $match: { "item.category": category } }] : []),
    { $sort: { "item.code": 1 } },
  ]);

  return rows.map((r) => {
    const opening = dec(r.opening),
      inQty = dec(r.inQty),
      outQty = dec(r.outQty);
    return {
      itemId: String(r._id),
      code: r.item.code,
      name: r.item.name,
      spec: r.item.spec,
      unit: r.item.unit,
      category: r.item.category,
      opening: opening.toString(),
      in: inQty.toString(),
      out: outQty.toString(),
      purchased: dec(r.purchased).toString(),
      sold: dec(r.sold).toString(),
      productionIssue: dec(r.productionIssue).toString(),
      productionReturn: dec(r.productionReturn).toString(),
      productionReceipt: dec(r.productionReceipt).toString(),
      otherIn: dec(r.otherIn).toString(),
      otherOut: dec(r.otherOut).toString(),
      closing: opening.plus(inQty).minus(outQty).toString(),
    };
  });
}

/** Confirmed raw-material receipts and sale issues by item for [from, to). */
export async function getPurchaseSales(from: Date, to: Date) {
  const zero = { $toDecimal: 0 };
  const rows = await Voucher.aggregate<{
    _id: Types.ObjectId;
    purchase: Types.Decimal128;
    sales: Types.Decimal128;
    item: { code: string; name: string; spec?: string; unit: string };
  }>([
    {
      $match: {
        status: VOUCHER_STATUS.CONFIRMED,
        type: { $in: [VOUCHER_TYPE.IMPORT_MATERIAL, VOUCHER_TYPE.EXPORT_PRODUCT] },
        voucherDate: { $gte: from, $lt: to },
      },
    },
    { $unwind: "$lines" },
    {
      $group: {
        _id: "$lines.itemId",
        purchase: {
          $sum: { $cond: [{ $eq: ["$type", VOUCHER_TYPE.IMPORT_MATERIAL] }, "$lines.quantity", zero] },
        },
        sales: {
          $sum: { $cond: [{ $eq: ["$type", VOUCHER_TYPE.EXPORT_PRODUCT] }, "$lines.quantity", zero] },
        },
      },
    },
    { $lookup: { from: Item.collection.name, localField: "_id", foreignField: "_id", as: "item" } },
    { $unwind: "$item" },
    { $sort: { "item.code": 1 } },
  ]);
  return rows.map((row) => ({
    itemId: String(row._id),
    code: row.item.code,
    name: row.item.name,
    spec: row.item.spec,
    unit: row.item.unit,
    purchase: row.purchase.toString(),
    sales: row.sales.toString(),
  }));
}

export type ReconStatus = "OVER" | "NO_NORM" | "UNDER" | "OK";

/**
 * Monthly norm reconciliation ("YYYY-MM", Vietnam time):
 * - Products received from production in the month x their direct ACTIVE BOM => theoretical requirement
 * - Compared with production issues net of returns, plus BOM component movements posted by legacy production receipts
 * * Items with excludeFromReconciliation are skipped.
 */
export async function getMonthlyReconciliation(
  period: string,
  defaultTolerancePercent = DEFAULT_RECONCILIATION_TOLERANCE_PERCENT,
  onlyAbnormal = false,
) {
  const outputs = await Item.find(itemCapabilityQuery("manufacture"), "_id").lean();
  const [produced, issued] = await Promise.all([
    StockTransaction.aggregate([
      {
        $match: {
          period,
          voucherType: "PRODUCTION_RECEIPT",
          itemId: { $in: outputs.map((item) => item._id) },
        },
      },
      {
        $lookup: {
          from: Voucher.collection.name,
          localField: "voucherId",
          foreignField: "_id",
          as: "voucher",
        },
      },
      { $unwind: "$voucher" },
      { $match: { $expr: { $lte: ["$lineNo", { $size: "$voucher.lines" }] } } },
      { $group: { _id: "$itemId", qty: { $sum: "$signedQuantity" } } },
    ]),
    StockTransaction.aggregate([
      {
        $match: {
          period,
          voucherType: { $in: ["EXPORT_PROCESSING", "PRODUCTION_RETURN", "PRODUCTION_RECEIPT"] },
        },
      },
      {
        $lookup: {
          from: Voucher.collection.name,
          localField: "voucherId",
          foreignField: "_id",
          as: "voucher",
        },
      },
      { $unwind: "$voucher" },
      {
        $match: {
          $expr: {
            $or: [
              {
                $in: ["$voucherType", ["EXPORT_PROCESSING", "PRODUCTION_RETURN"]],
              },
              {
                $and: [
                  { $eq: ["$voucherType", "PRODUCTION_RECEIPT"] },
                  { $gt: ["$lineNo", { $size: "$voucher.lines" }] },
                ],
              },
            ],
          },
        },
      },
      { $group: { _id: "$itemId", qty: { $sum: { $multiply: ["$signedQuantity", -1] } } } },
    ]),
  ]);

  const positiveProduced = produced.filter((entry) => dec(entry.qty).gt(0));
  const activeBoms = await Bom.find({
    outputItemId: { $in: positiveProduced.map((entry) => entry._id) },
    status: BOM_STATUS.ACTIVE,
  }).lean();
  const bomByOutputId = new Map(activeBoms.map((bom) => [String(bom.outputItemId), bom]));

  const itemIds = new Set<string>();
  for (const bom of activeBoms) {
    for (const component of bom.components) itemIds.add(String(component.itemId));
  }
  for (const entry of issued) itemIds.add(String(entry._id));
  for (const entry of positiveProduced) itemIds.add(String(entry._id));

  const items = await Item.find({ _id: { $in: [...itemIds].map((id) => new Types.ObjectId(id)) } }).lean();
  const itemById = new Map(items.map((item) => [String(item._id), item]));

  // Theoretical direct component requirement, merged across all production outputs.
  const need = new Map<string, { norm: Decimal; allowed: Decimal }>();
  const skippedProducts: { id: string; quantity: string }[] = [];
  for (const p of positiveProduced) {
    const q = dec(p.qty);
    const bom = bomByOutputId.get(String(p._id));
    if (!bom) {
      skippedProducts.push({ id: String(p._id), quantity: q.toString() });
      continue;
    }

    for (const line of bom.components) {
      const id = String(line.itemId);
      const item = itemById.get(id);
      if (!item) throw new Error(`ITEM_NOT_FOUND:${line.itemCode}`);
      const norm = q.mul(line.quantity.toString());
      const isNested = itemHasCapability(item, "manufacture");
      const tolerance = line.scrapPercent > 0 ? line.scrapPercent : isNested ? 0 : defaultTolerancePercent;
      const cur = need.get(id) ?? { norm: new Decimal(0), allowed: new Decimal(0) };
      cur.norm = cur.norm.plus(norm);
      cur.allowed = cur.allowed.plus(norm.mul(1 + tolerance / 100));
      need.set(id, cur);
    }
  }

  const actual = new Map<string, Decimal>(issued.map((i) => [String(i._id), dec(i.qty)]));
  const reportItemIds = new Set([...need.keys(), ...actual.keys()]);

  const rank: Record<ReconStatus, number> = { OVER: 0, NO_NORM: 1, UNDER: 2, OK: 3 };
  let rows = items
    .filter((it) => reportItemIds.has(String(it._id)) && !it.excludeFromReconciliation)
    .map((it) => {
      const id = String(it._id);
      const norm = need.get(id)?.norm ?? new Decimal(0);
      const allowed = need.get(id)?.allowed ?? new Decimal(0);
      const act = actual.get(id) ?? new Decimal(0);
      const diff = act.minus(norm);
      let status: ReconStatus = "OK";
      if (norm.isZero() && act.gt(0)) status = "NO_NORM";
      else if (act.gt(allowed)) status = "OVER";
      else if (act.lt(norm)) status = "UNDER";
      return {
        itemId: id,
        code: it.code,
        name: it.name,
        spec: it.spec,
        unit: it.unit,
        norm: norm.toString(),
        allowed: allowed.toString(),
        actual: act.toString(),
        diff: diff.toString(),
        diffPercent: norm.isZero() ? null : diff.div(norm).mul(100).toDecimalPlaces(2).toNumber(),
        status,
      };
    });

  if (onlyAbnormal) rows = rows.filter((r) => r.status !== "OK");
  rows.sort((a, b) => rank[a.status] - rank[b.status] || Math.abs(Number(b.diff)) - Math.abs(Number(a.diff)));
  const skipped = skippedProducts.map((x) => {
    const item = itemById.get(x.id);
    return {
      itemId: x.id,
      code: item?.code ?? x.id,
      name: item?.name ?? "",
      spec: item?.spec,
      quantity: x.quantity,
    };
  });

  return { rows, skipped };
}

/** Current stock per item (the "Stock" screen). Items without a movement yet show 0. */
export async function getCurrentStock(f: CurrentStockFilter) {
  const rows = await Item.aggregate<CurrentStockAggregateRow>([
    ...currentStockBaseStages(f),
    ...(f.lowOnly ? [{ $match: { isLow: true } }] : []),
    { $sort: { code: 1, _id: 1 } },
    { $project: { inv: 0, previousStock: 0, wip: 0 } },
  ]);
  return mapCurrentStockRows(rows);
}

export async function getCurrentStockPage(f: CurrentStockFilter & { page: number; pageSize: number }) {
  const lowOnlyStages: PipelineStage.FacetPipelineStage[] = f.lowOnly ? [{ $match: { isLow: true } }] : [];
  const [result] = await Item.aggregate<CurrentStockPageAggregation>([
    ...currentStockBaseStages(f),
    {
      $facet: {
        rows: [
          ...lowOnlyStages,
          { $sort: { code: 1, _id: 1 } },
          { $skip: (f.page - 1) * f.pageSize },
          { $limit: f.pageSize },
          { $project: { inv: 0, previousStock: 0, wip: 0 } },
        ],
        total: [...lowOnlyStages, { $count: "count" }],
        lowCount: [{ $match: { isLow: true } }, { $count: "count" }],
      },
    },
  ]);
  return {
    rows: mapCurrentStockRows(result?.rows ?? []),
    total: result?.total[0]?.count ?? 0,
    lowCount: result?.lowCount[0]?.count ?? 0,
    page: f.page,
    pageSize: f.pageSize,
  };
}

/** Stock card for one item over [from, to): opening balance plus every movement with its running balance */
export async function getStockCard(itemId: string, from: Date, to: Date) {
  const id = new Types.ObjectId(itemId);
  const [openingAgg, moves, item] = await Promise.all([
    StockTransaction.aggregate([
      { $match: { itemId: id, businessDate: { $lt: from } } },
      { $group: { _id: null, qty: { $sum: "$signedQuantity" } } },
    ]),
    StockTransaction.find({ itemId: id, businessDate: { $gte: from, $lt: to } })
      .sort({ businessDate: 1, _id: 1 })
      .lean(),
    Item.findById(id).lean(),
  ]);

  let running = dec(openingAgg[0]?.qty);
  return {
    item: item ? { code: item.code, name: item.name, unit: item.unit } : null,
    opening: dec(openingAgg[0]?.qty).toString(),
    // Running balance is recomputed in date order (opening + cumulative movements) so it is always monotonic
    // even when a voucher is back-dated. `postedBalance` is the balance at the moment the entry was posted.
    rows: moves.map((m) => {
      running = running.plus(dec(m.signedQuantity));
      return {
        date: m.businessDate,
        voucherNo: m.voucherNo,
        voucherType: m.voucherType,
        kind: m.kind,
        in: m.direction === "IN" ? m.quantity.toString() : "0",
        out: m.direction === "OUT" ? m.quantity.toString() : "0",
        balance: running.toString(),
        postedBalance: m.balanceAfter.toString(),
      };
    }),
  };
}

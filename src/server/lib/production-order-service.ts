import Decimal from "decimal.js";
import mongoose, { type ClientSession, Types } from "mongoose";

import {
  itemHasCapability,
  maxQuantityDecimalPlacesForUnit,
  PRODUCTION_ORDER_STATUS,
  type ProductionOrderStatus,
  VOUCHER_TYPE,
} from "@/lib/wms/constants";
import { BOM_STATUS, Bom } from "@/server/models/bom";
import { Counter } from "@/server/models/counter";
import { Item } from "@/server/models/item";
import { type IProductionOrder, ProductionOrder } from "@/server/models/production-order";
import { Voucher } from "@/server/models/voucher";

import { explodeBom } from "./bom-explode";
import { D, vnYear } from "./decimal";
import { getStockShortages } from "./stock-availability";
import { createDraftVoucher } from "./voucher-draft";
import { confirmVoucherInTransaction } from "./voucher-service";

type CreateInput = {
  productId: string;
  plannedQuantity: string;
  productionLine?: string;
  note?: string;
};

type StockInput = {
  voucherDate: Date;
  lines: { itemId: string; quantity: string }[];
};

type ReceiptInput = {
  voucherDate: Date;
  quantity: string;
  consumptions: { itemId: string; quantity: string }[];
};

function decimal(value: { toString(): string }) {
  return new Decimal(value.toString());
}

async function nextOrderNo(session: ClientSession, date: Date) {
  const year = vnYear(date);
  const counter = await Counter.findOneAndUpdate(
    { _id: `LSX-${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", session },
  );
  return `LSX-${year}-${String(counter?.seq).padStart(5, "0")}`;
}

function hasWip(order: IProductionOrder) {
  return order.materials.some((line) =>
    decimal(line.issuedQuantity)
      .minus(line.returnedQuantity.toString())
      .minus(line.consumedQuantity.toString())
      .greaterThan(0),
  );
}

export async function createProductionOrder(input: CreateInput, userId: string) {
  const [id] = await createProductionOrders([input], userId);
  if (!id) throw new Error("PRODUCTION_ORDER_CREATE_FAILED");
  return id;
}

export async function createProductionOrders(inputs: CreateInput[], userId: string) {
  const session = await mongoose.startSession();
  try {
    let orderIds: string[] = [];
    await session.withTransaction(async () => {
      const createdIds: string[] = [];
      for (const input of inputs) {
        const product = await Item.findById(input.productId).session(session);
        if (!product || !product.isActive || !itemHasCapability(product, "manufacture")) {
          throw new Error("PRODUCT_NOT_FOUND");
        }
        const quantity = new Decimal(input.plannedQuantity);
        if (!quantity.greaterThan(0)) throw new Error("QTY_MUST_BE_POSITIVE");
        if (quantity.decimalPlaces() > maxQuantityDecimalPlacesForUnit(product.unit)) {
          throw new Error(`QTY_TOO_MANY_DECIMALS:${product.code}`);
        }

        const bom = await Bom.findOne({
          outputItemId: product._id,
          status: BOM_STATUS.ACTIVE,
        })
          .session(session)
          .lean();
        if (!bom) throw new Error(`BOM_NOT_FOUND:${product.code}`);
        const needs = await explodeBom(product._id, input.plannedQuantity, {
          directOnly: true,
          includeIntermediate: true,
          session,
        });
        const componentItems = await Item.find({
          _id: { $in: [...needs.keys()] },
        })
          .session(session)
          .lean();
        const componentById = new Map(componentItems.map((item) => [String(item._id), item]));
        const materials = [...needs].map(([itemId, need]) => {
          const item = componentById.get(itemId);
          if (!item) throw new Error(`ITEM_NOT_FOUND:${itemId}`);
          if (!item.isActive) throw new Error(`BOM_ITEM_INACTIVE:${item.code}`);
          if (!itemHasCapability(item, "consume")) throw new Error(`BOM_ITEM_NOT_CONSUMABLE:${item.code}`);
          const rounded = need.norm.toDecimalPlaces(maxQuantityDecimalPlacesForUnit(item.unit), Decimal.ROUND_UP);
          return {
            itemId: item._id,
            itemCode: item.code,
            itemName: item.name,
            unit: item.unit,
            plannedQuantity: D(rounded.toString()),
            issuedQuantity: D("0"),
            returnedQuantity: D("0"),
            consumedQuantity: D("0"),
          };
        });
        materials.sort((a, b) => a.itemCode.localeCompare(b.itemCode));

        const [order] = await ProductionOrder.create(
          [
            {
              orderNo: await nextOrderNo(session, new Date()),
              productId: product._id,
              productCode: product.code,
              productName: product.name,
              productionLine: input.productionLine ?? product.productionLine,
              unit: product.unit,
              plannedQuantity: D(input.plannedQuantity),
              completedQuantity: D("0"),
              status: PRODUCTION_ORDER_STATUS.PLANNED,
              bomId: bom._id,
              bomVersion: bom.version,
              materials,
              note: input.note,
              createdBy: new Types.ObjectId(userId),
            },
          ],
          { session },
        );
        if (!order) throw new Error("PRODUCTION_ORDER_CREATE_FAILED");
        createdIds.push(String(order._id));
      }
      orderIds = createdIds;
    });
    return orderIds;
  } finally {
    await session.endSession();
  }
}

export async function checkProductionOrderStock(inputs: CreateInput[]) {
  const requirements = new Map<string, Decimal>();
  for (const input of inputs) {
    const needs = await explodeBom(input.productId, input.plannedQuantity, {
      directOnly: true,
      includeIntermediate: true,
    });
    const componentItems = await Item.find({
      _id: { $in: [...needs.keys()] },
    }).lean();
    const componentById = new Map(componentItems.map((item) => [String(item._id), item]));
    for (const [itemId, need] of needs) {
      const item = componentById.get(itemId);
      if (!item) throw new Error(`ITEM_NOT_FOUND:${itemId}`);
      const quantity = need.norm.toDecimalPlaces(maxQuantityDecimalPlacesForUnit(item.unit), Decimal.ROUND_UP);
      requirements.set(itemId, (requirements.get(itemId) ?? new Decimal(0)).plus(quantity));
    }
  }
  return getStockShortages(
    [...requirements].map(([itemId, quantity]) => ({
      itemId,
      quantity,
    })),
  );
}

export async function updateProductionOrderNote(orderId: string, note: string) {
  const update = note ? { $set: { note } } : { $unset: { note: 1 } };
  const result = await ProductionOrder.updateOne({ _id: orderId }, update, {
    runValidators: true,
  });
  if (result.matchedCount === 0) throw new Error("PRODUCTION_ORDER_NOT_FOUND");
}

export async function changeProductionOrderStatus(
  orderId: string,
  status: ProductionOrderStatus,
  reason: string | undefined,
) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const order = await ProductionOrder.findById(orderId).session(session);
      if (!order) throw new Error("PRODUCTION_ORDER_NOT_FOUND");
      const current = order.status;
      const now = new Date();

      const transitions: Record<ProductionOrderStatus, ProductionOrderStatus[]> = {
        PLANNED: [PRODUCTION_ORDER_STATUS.RUNNING, PRODUCTION_ORDER_STATUS.CANCELLED],
        RUNNING: [PRODUCTION_ORDER_STATUS.PAUSED, PRODUCTION_ORDER_STATUS.COMPLETED, PRODUCTION_ORDER_STATUS.CANCELLED],
        PAUSED: [PRODUCTION_ORDER_STATUS.RUNNING, PRODUCTION_ORDER_STATUS.CANCELLED],
        COMPLETED: [],
        CANCELLED: [],
      };
      if (!transitions[current].includes(status)) throw new Error("PRODUCTION_ORDER_TRANSITION_INVALID");
      if (
        (status === PRODUCTION_ORDER_STATUS.PAUSED || status === PRODUCTION_ORDER_STATUS.CANCELLED) &&
        !reason?.trim()
      ) {
        throw new Error("PRODUCTION_REASON_REQUIRED");
      }
      if (status === PRODUCTION_ORDER_STATUS.COMPLETED) {
        if (!decimal(order.completedQuantity).equals(order.plannedQuantity.toString())) {
          throw new Error("PRODUCTION_ORDER_NOT_COMPLETE");
        }
        if (hasWip(order)) throw new Error("PRODUCTION_WIP_REMAINS");
        order.completedAt = now;
      }
      if (status === PRODUCTION_ORDER_STATUS.CANCELLED) {
        if (hasWip(order)) throw new Error("PRODUCTION_WIP_REMAINS");
        order.cancelledAt = now;
        order.cancelReason = reason?.trim();
      }
      if (status === PRODUCTION_ORDER_STATUS.RUNNING) {
        if (current === PRODUCTION_ORDER_STATUS.PLANNED) order.startedAt = now;
        order.pausedAt = undefined;
        order.pauseReason = undefined;
      }
      if (status === PRODUCTION_ORDER_STATUS.PAUSED) {
        order.pausedAt = now;
        order.pauseReason = reason?.trim();
      }

      order.status = status;
      await order.save({ session });
    });
  } finally {
    await session.endSession();
  }
}

async function postProductionVoucher(
  orderId: string,
  input: StockInput | ReceiptInput,
  type: "ISSUE" | "RETURN" | "RECEIPT",
  userId: string,
) {
  const session = await mongoose.startSession();
  try {
    let voucherId = "";
    await session.withTransaction(async () => {
      const order = await ProductionOrder.findById(orderId).session(session).lean();
      if (!order) throw new Error("PRODUCTION_ORDER_NOT_FOUND");

      const common = {
        voucherDate: input.voucherDate,
        batchNote: order.orderNo,
        productionOrderId: String(order._id),
        note: type === "RETURN" ? `Return unused materials from ${order.orderNo}` : undefined,
      };
      const draft =
        type === "ISSUE"
          ? await createDraftVoucher(
              {
                ...common,
                type: VOUCHER_TYPE.EXPORT_PROCESSING,
                issueReason: "PROCESSING_DELIVERY",
                lines: (input as StockInput).lines,
              },
              userId,
              session,
            )
          : type === "RETURN"
            ? await createDraftVoucher(
                {
                  ...common,
                  type: VOUCHER_TYPE.PRODUCTION_RETURN,
                  lines: (input as StockInput).lines,
                },
                userId,
                session,
              )
            : await createDraftVoucher(
                {
                  ...common,
                  type: VOUCHER_TYPE.PRODUCTION_RECEIPT,
                  lines: [
                    {
                      itemId: String(order.productId),
                      quantity: (input as ReceiptInput).quantity,
                    },
                  ],
                  productionConsumptions: (input as ReceiptInput).consumptions,
                },
                userId,
                session,
              );
      const confirmed = await confirmVoucherInTransaction(String(draft._id), userId, session);
      voucherId = String(confirmed._id);
    });
    return voucherId;
  } finally {
    await session.endSession();
  }
}

export function issueProductionMaterials(orderId: string, input: StockInput, userId: string) {
  return postProductionVoucher(orderId, input, "ISSUE", userId);
}

export function returnProductionMaterials(orderId: string, input: StockInput, userId: string) {
  return postProductionVoucher(orderId, input, "RETURN", userId);
}

export function receiveProductionOutput(orderId: string, input: ReceiptInput, userId: string) {
  return postProductionVoucher(orderId, input, "RECEIPT", userId);
}

function serializeOrder(order: IProductionOrder) {
  return {
    _id: String(order._id),
    orderNo: order.orderNo,
    productId: String(order.productId),
    productCode: order.productCode,
    productName: order.productName,
    productionLine: order.productionLine,
    unit: order.unit,
    plannedQuantity: order.plannedQuantity.toString(),
    completedQuantity: order.completedQuantity.toString(),
    remainingQuantity: decimal(order.plannedQuantity).minus(order.completedQuantity.toString()).toString(),
    status: order.status,
    bomId: String(order.bomId),
    bomVersion: order.bomVersion,
    materials: order.materials.map((line) => ({
      itemId: String(line.itemId),
      itemCode: line.itemCode,
      itemName: line.itemName,
      unit: line.unit,
      plannedQuantity: line.plannedQuantity.toString(),
      issuedQuantity: line.issuedQuantity.toString(),
      returnedQuantity: line.returnedQuantity.toString(),
      consumedQuantity: line.consumedQuantity.toString(),
      wipQuantity: decimal(line.issuedQuantity)
        .minus(line.returnedQuantity.toString())
        .minus(line.consumedQuantity.toString())
        .toString(),
    })),
    note: order.note,
    pauseReason: order.pauseReason,
    cancelReason: order.cancelReason,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export async function listProductionOrders(input: {
  status?: ProductionOrderStatus;
  productionLine?: string;
  q?: string;
  page: number;
  pageSize: number;
}) {
  const match: Record<string, unknown> = {};
  if (input.status) match.status = input.status;
  if (input.productionLine) match.productionLine = input.productionLine;
  if (input.q) {
    const expression = new RegExp(input.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const productIds = await Item.find(
      { $or: [{ code: expression }, { name: expression }, { spec: expression }] },
      { _id: 1 },
    ).lean();
    const search = { $regex: expression.source, $options: "i" };
    match.$or = [
      { orderNo: search },
      { productCode: search },
      { productName: search },
      { productId: { $in: productIds.map((item) => item._id) } },
    ];
  }
  const [orders, total] = await Promise.all([
    ProductionOrder.find(match)
      .sort({ createdAt: -1, _id: -1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .lean(),
    ProductionOrder.countDocuments(match),
  ]);
  return {
    rows: orders.map((order) => {
      const serialized = serializeOrder(order as unknown as IProductionOrder);
      const { materials, bomId: _bomId, ...row } = serialized;
      return {
        ...row,
        materialCount: materials.length,
        wipLineCount: materials.filter((line) => new Decimal(line.wipQuantity).greaterThan(0)).length,
      };
    }),
    total,
    page: input.page,
    pageSize: input.pageSize,
  };
}

export async function getProductionOrder(orderId: string) {
  const order = await ProductionOrder.findById(orderId).lean();
  if (!order) return null;
  const vouchers = await Voucher.find({ productionOrderId: order._id })
    .sort({ voucherDate: -1, _id: -1 })
    .limit(50)
    .lean();
  return {
    ...serializeOrder(order as unknown as IProductionOrder),
    vouchers: vouchers.map((voucher) => ({
      _id: String(voucher._id),
      voucherNo: voucher.voucherNo,
      type: voucher.type,
      status: voucher.status,
      voucherDate: voucher.voucherDate,
      lineCount: voucher.lines.length,
    })),
  };
}

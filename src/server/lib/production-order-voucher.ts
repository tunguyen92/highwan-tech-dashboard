import Decimal from "decimal.js";
import type { ClientSession } from "mongoose";

import { PRODUCTION_ORDER_STATUS } from "@/lib/wms/constants";
import { type IProductionOrder, ProductionOrder } from "@/server/models/production-order";
import type { IVoucher } from "@/server/models/voucher";

import { D } from "./decimal";

const VOUCHER_TYPE = {
  ISSUE: "EXPORT_PROCESSING",
  RETURN: "PRODUCTION_RETURN",
  RECEIPT: "PRODUCTION_RECEIPT",
} as const;

function quantity(value: { toString(): string }) {
  return new Decimal(value.toString());
}

function materialById(order: IProductionOrder) {
  return new Map(order.materials.map((line) => [String(line.itemId), line]));
}

function wipQuantity(line: IProductionOrder["materials"][number]) {
  return quantity(line.issuedQuantity).minus(line.returnedQuantity.toString()).minus(line.consumedQuantity.toString());
}

function assertInvariant(order: IProductionOrder) {
  for (const line of order.materials) {
    if (quantity(line.issuedQuantity).isNegative()) throw new Error(`PRODUCTION_ISSUED_NEGATIVE:${line.itemCode}`);
    if (quantity(line.returnedQuantity).isNegative()) throw new Error(`PRODUCTION_RETURNED_NEGATIVE:${line.itemCode}`);
    if (quantity(line.consumedQuantity).isNegative()) throw new Error(`PRODUCTION_CONSUMED_NEGATIVE:${line.itemCode}`);
    if (wipQuantity(line).isNegative()) throw new Error(`PRODUCTION_WIP_NEGATIVE:${line.itemCode}`);
  }
  if (quantity(order.completedQuantity).isNegative()) throw new Error("PRODUCTION_COMPLETED_NEGATIVE");
}

export async function applyProductionVoucherChange(voucher: IVoucher, direction: 1 | -1, session: ClientSession) {
  if (!voucher.productionOrderId) return;
  const order = await ProductionOrder.findById(voucher.productionOrderId).session(session);
  if (!order) throw new Error("PRODUCTION_ORDER_NOT_FOUND");
  const materials = materialById(order);
  const delta = new Decimal(direction);

  if (
    direction === -1 &&
    (order.status === PRODUCTION_ORDER_STATUS.COMPLETED || order.status === PRODUCTION_ORDER_STATUS.CANCELLED)
  ) {
    order.status = PRODUCTION_ORDER_STATUS.RUNNING;
    order.completedAt = undefined;
    order.cancelledAt = undefined;
    order.cancelReason = undefined;
  }

  if (direction === 1) {
    if (voucher.type === VOUCHER_TYPE.ISSUE && order.status !== PRODUCTION_ORDER_STATUS.RUNNING) {
      throw new Error("PRODUCTION_ORDER_NOT_RUNNING");
    }
    if (
      voucher.type === VOUCHER_TYPE.RETURN &&
      order.status !== PRODUCTION_ORDER_STATUS.RUNNING &&
      order.status !== PRODUCTION_ORDER_STATUS.PAUSED
    ) {
      throw new Error("PRODUCTION_RETURN_NOT_ALLOWED");
    }
    if (voucher.type === VOUCHER_TYPE.RECEIPT && order.status !== PRODUCTION_ORDER_STATUS.RUNNING) {
      throw new Error("PRODUCTION_ORDER_NOT_RUNNING");
    }
  }

  if (voucher.type === VOUCHER_TYPE.ISSUE) {
    for (const line of voucher.lines) {
      const material = materials.get(String(line.itemId));
      if (!material) throw new Error(`PRODUCTION_ITEM_NOT_IN_BOM:${line.itemCode}`);
      material.issuedQuantity = D(
        quantity(material.issuedQuantity).plus(quantity(line.quantity).mul(delta)).toString(),
      );
    }
  } else if (voucher.type === VOUCHER_TYPE.RETURN) {
    for (const line of voucher.lines) {
      const material = materials.get(String(line.itemId));
      if (!material) throw new Error(`PRODUCTION_ITEM_NOT_IN_BOM:${line.itemCode}`);
      const next = quantity(material.returnedQuantity).plus(quantity(line.quantity).mul(delta));
      if (next.greaterThan(material.issuedQuantity.toString())) {
        throw new Error(`PRODUCTION_RETURN_EXCEEDS_ISSUED:${line.itemCode}`);
      }
      material.returnedQuantity = D(next.toString());
    }
  } else if (voucher.type === VOUCHER_TYPE.RECEIPT) {
    if (voucher.lines.length !== 1 || String(voucher.lines[0]?.itemId) !== String(order.productId)) {
      throw new Error("PRODUCTION_OUTPUT_INVALID");
    }
    const outputLine = voucher.lines[0];
    if (!outputLine) throw new Error("PRODUCTION_OUTPUT_INVALID");
    const completed = quantity(order.completedQuantity).plus(quantity(outputLine.quantity).mul(delta));
    if (completed.greaterThan(order.plannedQuantity.toString())) {
      throw new Error("PRODUCTION_QUANTITY_EXCEEDED");
    }
    order.completedQuantity = D(completed.toString());

    const consumptions = voucher.productionConsumptions ?? [];
    if (consumptions.length === 0) throw new Error("PRODUCTION_CONSUMPTION_REQUIRED");
    for (const consumption of consumptions) {
      const material = materials.get(String(consumption.itemId));
      if (!material) throw new Error(`PRODUCTION_ITEM_NOT_IN_BOM:${consumption.itemCode}`);
      material.consumedQuantity = D(
        quantity(material.consumedQuantity).plus(quantity(consumption.quantity).mul(delta)).toString(),
      );
    }
  } else {
    throw new Error("PRODUCTION_VOUCHER_TYPE_INVALID");
  }
  assertInvariant(order);
  await order.save({ session });
}

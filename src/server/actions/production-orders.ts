"use server";

import { run } from "@/server/lib/action";
import {
  changeProductionOrderStatus,
  checkProductionOrderStock,
  createProductionOrder,
  createProductionOrders,
  getProductionOrder,
  issueProductionMaterials,
  listProductionOrders,
  receiveProductionOutput,
  returnProductionMaterials,
  updateProductionOrderNote,
} from "@/server/lib/production-order-service";
import {
  objectId,
  productionIssueSchema,
  productionOrderBatchCreateSchema,
  productionOrderCreateSchema,
  productionOrderFilterSchema,
  productionOrderNoteSchema,
  productionOrderStatusSchema,
  productionReceiptSchema,
  productionReturnSchema,
} from "@/server/lib/schemas";

export async function listProductionOrdersAction(input: unknown = {}) {
  return run("production:read", async () => listProductionOrders(productionOrderFilterSchema.parse(input)));
}

export async function getProductionOrderAction(orderId: unknown) {
  return run("production:read", async () => getProductionOrder(objectId.parse(orderId)));
}

export async function createProductionOrderAction(input: unknown) {
  return run("production:write", async (user) => {
    const id = await createProductionOrder(productionOrderCreateSchema.parse(input), user.id);
    return { id };
  });
}

export async function createProductionOrdersAction(input: unknown) {
  return run("production:write", async (user) => {
    const { productionLine, note, orders } = productionOrderBatchCreateSchema.parse(input);
    const ids = await createProductionOrders(
      orders.map((order) => ({ ...order, productionLine, note })),
      user.id,
    );
    return { ids };
  });
}

export async function checkProductionOrderStockAction(input: unknown) {
  return run("production:write", async () => {
    const { productionLine, orders } = productionOrderBatchCreateSchema.parse(input);
    return checkProductionOrderStock(orders.map((order) => ({ ...order, productionLine })));
  });
}

export async function changeProductionOrderStatusAction(orderId: unknown, input: unknown) {
  return run("production:write", async () => {
    const parsed = productionOrderStatusSchema.parse(input);
    await changeProductionOrderStatus(objectId.parse(orderId), parsed.status, parsed.reason);
    return true;
  });
}

export async function updateProductionOrderNoteAction(orderId: unknown, input: unknown) {
  return run("production:write", async () => {
    const { note } = productionOrderNoteSchema.parse(input);
    await updateProductionOrderNote(objectId.parse(orderId), note);
    return true;
  });
}

export async function issueProductionMaterialsAction(orderId: unknown, input: unknown) {
  return run("voucher:confirm", async (user) => {
    const id = await issueProductionMaterials(objectId.parse(orderId), productionIssueSchema.parse(input), user.id);
    return { id };
  });
}

export async function returnProductionMaterialsAction(orderId: unknown, input: unknown) {
  return run("voucher:confirm", async (user) => {
    const id = await returnProductionMaterials(objectId.parse(orderId), productionReturnSchema.parse(input), user.id);
    return { id };
  });
}

export async function receiveProductionOutputAction(orderId: unknown, input: unknown) {
  return run("voucher:confirm", async (user) => {
    const id = await receiveProductionOutput(objectId.parse(orderId), productionReceiptSchema.parse(input), user.id);
    return { id };
  });
}

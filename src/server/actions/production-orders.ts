"use server";

import { run } from "@/server/lib/action";
import {
  changeProductionOrderStatus,
  createProductionOrder,
  getProductionOrder,
  issueProductionMaterials,
  listProductionOrders,
  receiveProductionOutput,
  returnProductionMaterials,
} from "@/server/lib/production-order-service";
import {
  objectId,
  productionIssueSchema,
  productionOrderCreateSchema,
  productionOrderFilterSchema,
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

export async function changeProductionOrderStatusAction(orderId: unknown, input: unknown) {
  return run("production:write", async () => {
    const parsed = productionOrderStatusSchema.parse(input);
    await changeProductionOrderStatus(objectId.parse(orderId), parsed.status, parsed.reason);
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

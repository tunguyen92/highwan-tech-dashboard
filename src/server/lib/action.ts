import { ZodError } from "zod";

import { getServerT } from "@/lib/i18n/server";
import type { Permission } from "@/lib/wms/permissions";

import { requirePermission, type SessionUser } from "./auth";
import { connectDB } from "./db";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

// User-facing messages (Vietnamese). Unknown errors are logged and never leaked to the client.
const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Please sign in.",
  FORBIDDEN: "You do not have permission to do this.",
  INVALID_CREDENTIALS: "Wrong username or password.",
  ACCOUNT_LOCKED: "The account is temporarily locked after too many failed attempts. Please try again later.",
  VALIDATION: "Invalid data.",
  DUPLICATE_KEY: "Duplicate data.",
  INSUFFICIENT_STOCK: "Not enough stock",
  INSUFFICIENT_STOCK_FOR_CANCEL:
    "Cannot cancel because there is not enough stock now (the goods were already issued). Cancel the related issue voucher first.",
  VOUCHER_NOT_DRAFT: "The voucher is no longer a draft.",
  VOUCHER_NOT_CONFIRMED: "Only confirmed vouchers can be processed.",
  VOUCHER_NOT_EDITABLE: "Only draft vouchers can be edited or deleted.",
  VOUCHER_FOLLOW_UP_INVALID: "A follow-up draft cannot be created for this voucher type.",
  VOUCHER_FOLLOW_UP_NO_ITEMS: "The confirmed voucher has no items allowed on the follow-up voucher.",
  VOUCHER_TYPE_DEPRECATED: "Production issue vouchers are no longer supported. Use a production receipt.",
  PRODUCTION_VOUCHER_REQUIRES_ORDER: "This production voucher must be linked to a production order.",
  PRODUCTION_VOUCHER_TYPE_INVALID: "Invalid production voucher type.",
  VOUCHER_EMPTY: "The voucher has no lines.",
  VOUCHER_DUPLICATE_ITEM: "The voucher contains a duplicate item.",
  VOUCHER_TYPE_INVALID: "Invalid voucher type.",
  CANCEL_REASON_REQUIRED: "A cancellation reason is required.",
  PRODUCT_NOT_FOUND: "Manufacturable item not found.",
  ITEM_NOT_FOUND: "Item not found",
  ITEM_INACTIVE: "Item is deactivated",
  ITEM_NOT_STOCKED: "This item is not stocked",
  ITEM_CAPABILITY_NOT_ALLOWED: "Item capabilities do not fit the voucher type",
  MATERIAL_NOT_SELLABLE: "Raw materials cannot be enabled for sale.",
  ITEM_NOT_CONSUMABLE: "Item cannot be consumed in production",
  QTY_MUST_BE_POSITIVE: "Quantity must be greater than 0",
  QTY_TOO_MANY_DECIMALS: "Quantity has more decimal places than allowed",
  REMARK_QTY_MUST_BE_POSITIVE: "Remark quantity must be greater than 0",
  REMARK_UNIT_REQUIRED: "Select BOX or BAG for the remark quantity",
  ITEM_FIELD_LOCKED: "This item already has data, so its code, category and unit cannot be changed.",
  ITEM_HAS_STOCK: "The item still has stock and cannot be deactivated.",
  ITEM_HAS_BOM: "This item is used by a BOM and cannot be deleted. Delete the related BOMs first.",
  ITEM_IN_USE: "This item has existing data and cannot be deleted.",
  ITEM_NOT_SELLABLE: "Only items enabled for sale can have a selling price.",
  ITEM_PRICE_CATEGORY_INVALID: "Only semi-finished and finished products can have a managed price.",
  PRICE_VERSION_EXISTS: "A price version already exists for this item and effective date.",
  PRICE_VERSION_NOT_FOUND: "The price version could not be saved.",
  BOM_NOT_FOUND: "No active BOM for",
  BOM_CIRCULAR_REFERENCE: "The BOM contains a circular reference.",
  BOM_TOO_DEEP: "The BOM has too many levels.",
  BOM_DUPLICATE_LINE: "The BOM has a duplicate line.",
  BOM_SELF_REFERENCE: "A BOM cannot contain itself.",
  BOM_EMPTY: "The BOM has no lines.",
  BOM_QTY_MUST_BE_POSITIVE: "BOM quantities must be greater than 0.",
  BOM_ONLY_DRAFT_CAN_BE_ACTIVATED: "Only draft BOMs can be activated.",
  BOM_OUTPUT_MUST_BE_MANUFACTURABLE: "A BOM can only be created for items enabled for manufacturing.",
  BOM_ITEM_NOT_CONSUMABLE: "A BOM component must be enabled for production consumption.",
  BOM_LINE_ITEM_NOT_FOUND: "An item in the BOM does not exist.",
  BOM_ITEM_INACTIVE: "A BOM item is deactivated",
  BOM_DRAFT_EXISTS: "A draft of this BOM already exists.",
  BOM_NOT_EDITABLE: "Only draft BOMs can be edited or deleted.",
  PRODUCTION_ORDER_NOT_FOUND: "Production order not found.",
  PRODUCTION_ORDER_NOT_RUNNING: "The production order must be running for this operation.",
  PRODUCTION_RETURN_NOT_ALLOWED: "Items can only be returned while the order is running or paused.",
  PRODUCTION_ORDER_TRANSITION_INVALID: "This production-order status change is not allowed.",
  PRODUCTION_REASON_REQUIRED: "A reason is required for pausing or cancelling an order.",
  PRODUCTION_ORDER_NOT_COMPLETE: "The completed quantity must equal the planned quantity.",
  PRODUCTION_WIP_REMAINS: "Return or consume all materials on the production line first.",
  PRODUCTION_QUANTITY_EXCEEDED: "The production quantity exceeds the planned quantity.",
  PRODUCTION_ITEM_NOT_IN_BOM: "This item is not in the production order.",
  PRODUCTION_RETURN_EXCEEDS_ISSUED: "The returned quantity exceeds the issued quantity.",
  PRODUCTION_WIP_NEGATIVE: "This operation would make the on-production-line quantity negative.",
  PRODUCTION_OUTPUT_INVALID: "The received item does not match the production order.",
  PRODUCTION_CONSUMPTION_REQUIRED: "Record the actual materials consumed by this output.",
  USER_NOT_FOUND: "User not found.",
  CANNOT_MODIFY_SELF: "You cannot change your own role or lock yourself.",
  LAST_ADMIN: "At least one active administrator must remain.",
  WRONG_PASSWORD: "The current password is incorrect.",
};

/** Converts documents to JSON-safe plain data: Decimal128 -> string, ObjectId -> string, Date -> ISO string */
export function toPlain<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (v && typeof v === "object" && "$numberDecimal" in v ? v.$numberDecimal : v)),
  );
}

async function fail(e: any): Promise<ActionResult<never>> {
  const t = await getServerT();
  if (e instanceof ZodError) {
    const i = e.issues[0];
    return {
      ok: false,
      code: "VALIDATION",
      message: `${t(MESSAGES.VALIDATION)} (${i.path.join(".") || "input"}: ${i.message})`,
    };
  }
  if (e?.code === 11000) {
    return {
      ok: false,
      code: "DUPLICATE_KEY",
      message: `${t(MESSAGES.DUPLICATE_KEY)} (${Object.keys(e.keyValue ?? {}).join(", ")})`,
    };
  }
  const [code, ...rest] = String(e?.message ?? "").split(":");
  if (MESSAGES[code]) {
    const detail = rest.join(":");
    return { ok: false, code, message: detail ? `${t(MESSAGES[code])} (${detail})` : t(MESSAGES[code]) };
  }
  console.error("[action error]", e);
  return { ok: false, code: "INTERNAL", message: t("Something went wrong, please try again.") };
}

/** Runs an authorized action: connect, check permission, execute, serialize, map errors */
export async function run<T>(permission: Permission, fn: (user: SessionUser) => Promise<T>): Promise<ActionResult<T>> {
  try {
    await connectDB();
    const user = await requirePermission(permission);
    return { ok: true, data: toPlain(await fn(user)) };
  } catch (e) {
    return await fail(e);
  }
}

/** Same as run, for actions that need no session (login) */
export async function runPublic<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    await connectDB();
    return { ok: true, data: toPlain(await fn()) };
  } catch (e) {
    return await fail(e);
  }
}

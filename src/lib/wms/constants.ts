export const ITEM_CATEGORY = {
  MATERIAL: "MATERIAL",
  SEMI: "SEMI",
  PRODUCT: "PRODUCT",
} as const;
export type ItemCategory = (typeof ITEM_CATEGORY)[keyof typeof ITEM_CATEGORY];

export const ITEM_CATEGORY_LABEL: Record<ItemCategory, string> = {
  MATERIAL: "Raw material",
  SEMI: "Semi-finished",
  PRODUCT: "Finished product",
};

export const ITEM_PRICE_CATEGORIES = [ITEM_CATEGORY.SEMI, ITEM_CATEGORY.PRODUCT] as const;

export function itemHasManagedPrice(item: { category: ItemCategory }) {
  return ITEM_PRICE_CATEGORIES.some((category) => item.category === category);
}

export const ITEM_CAPABILITY = {
  PURCHASE: "purchase",
  SELL: "sell",
  MANUFACTURE: "manufacture",
  CONSUME: "consume",
} as const;
export type ItemCapability = (typeof ITEM_CAPABILITY)[keyof typeof ITEM_CAPABILITY];
export type ItemCapabilities = Record<ItemCapability, boolean>;

export const DEFAULT_ITEM_CAPABILITIES: Record<ItemCategory, ItemCapabilities> = {
  MATERIAL: { purchase: true, sell: false, manufacture: false, consume: true },
  SEMI: { purchase: false, sell: false, manufacture: true, consume: true },
  PRODUCT: { purchase: false, sell: true, manufacture: true, consume: true },
};

export function itemCapabilities(item: {
  category: ItemCategory;
  capabilities?: Partial<ItemCapabilities>;
}): ItemCapabilities {
  const defaults = DEFAULT_ITEM_CAPABILITIES[item.category];
  return {
    purchase: item.capabilities?.purchase ?? defaults.purchase,
    sell: item.category !== ITEM_CATEGORY.MATERIAL && (item.capabilities?.sell ?? defaults.sell),
    manufacture: item.capabilities?.manufacture ?? defaults.manufacture,
    consume: item.capabilities?.consume ?? defaults.consume,
  };
}

export function itemHasCapability(
  item: { category: ItemCategory; capabilities?: Partial<ItemCapabilities> },
  capability: ItemCapability,
) {
  return itemCapabilities(item)[capability];
}

export const SALE_PRODUCTION_LINE_NAMES = ["BIDET", "LW/BT", "LW ASSY", "FUSE ASSY", "AL"] as const;
export type SaleProductionLine = (typeof SALE_PRODUCTION_LINE_NAMES)[number];

export function productionLineValues(productionLine: string) {
  return productionLine === "LW/BT" ? ["LW/BT", "LW-BT"] : [productionLine];
}

export function itemMatchesProductionLine(itemProductionLine: string | undefined, productionLine: string) {
  return productionLineValues(productionLine).includes(itemProductionLine ?? "");
}

export const PRODUCTION_ORDER_BATCH_LIMIT = 50;

export const SALE_PRODUCTION_LINES = [
  { name: "BIDET", sheetName: "BIDET", prefixes: ["BD"] },
  { name: "LW/BT", sheetName: "LW-BT", prefixes: ["LB"] },
  { name: "LW ASSY", sheetName: "LW ASSY", prefixes: ["CW"] },
  { name: "FUSE ASSY", sheetName: "FUSE ASSY", prefixes: ["AF"] },
  { name: "AL", sheetName: "AL", prefixes: ["A"] },
] as const;

const SALE_LINE_PREFIXES = SALE_PRODUCTION_LINES.flatMap((line) =>
  line.prefixes.map((prefix) => ({ name: line.name, prefix })),
).sort((a, b) => b.prefix.length - a.prefix.length);

export function saleProductionLineFromVoucherNo(voucherNo: string): SaleProductionLine | null {
  const normalized = voucherNo.trim().toUpperCase();
  return SALE_LINE_PREFIXES.find(({ prefix }) => normalized.startsWith(prefix))?.name ?? null;
}

export const QTY_MAX_DECIMAL_PLACES = 10;
export const DEFAULT_BOM_SCRAP_PERCENT = 0.03;
export const DEFAULT_RECONCILIATION_TOLERANCE_PERCENT = 0.03;

export const maxQuantityDecimalPlacesForUnit = (unit: string) =>
  unit.trim().toUpperCase() === "M" || unit.trim().toUpperCase() === "KG" ? QTY_MAX_DECIMAL_PLACES : 0;

const quantityPattern = new RegExp(`^\\d+(?:\\.(\\d{1,${QTY_MAX_DECIMAL_PLACES}}))?$`);
const exactDecimalPattern = /^\d+(?:\.\d+)?$/;

export const isQuantityValid = (quantity: string) => exactDecimalPattern.test(quantity);

export const isQuantityValidForUnit = (quantity: string, unit: string) => {
  const match = quantityPattern.exec(quantity);
  if (!match) return false;
  const decimalPlaces = (match[1] ?? "").replace(/0+$/, "").length;
  return decimalPlaces <= maxQuantityDecimalPlacesForUnit(unit);
};

export const VOUCHER_REMARK_UNIT = {
  BOX: "BOX",
  BAG: "BAG",
} as const;
export type VoucherRemarkUnit = (typeof VOUCHER_REMARK_UNIT)[keyof typeof VOUCHER_REMARK_UNIT];

export const VOUCHER_ISSUE_REASONS = {
  PROCESSING_DELIVERY: "Xuất sản xuất",
  PROCESSING_SUBCONTRACT: "Xuất hàng gia công",
  SAMPLE: "Hàng mẫu",
  NOT_GOOD: "Hàng Not good",
  RETURN_NOT_GOOD: "Trả hàng Not good",
  RETURN_MATERIAL: "Trả nguyên vật liệu",
} as const;
export type VoucherIssueReason = keyof typeof VOUCHER_ISSUE_REASONS;
export const DEFAULT_VOUCHER_ISSUE_REASON: VoucherIssueReason = "PROCESSING_DELIVERY";
export const VOUCHER_ISSUE_REASON_LABEL: Record<VoucherIssueReason, string> = {
  PROCESSING_DELIVERY: "Production issue",
  PROCESSING_SUBCONTRACT: "Subcontract processing",
  SAMPLE: "Samples",
  NOT_GOOD: "Not good goods",
  RETURN_NOT_GOOD: "Return not good goods",
  RETURN_MATERIAL: "Return raw materials",
};

export const BOM_STATUS = {
  DRAFT: "DRAFT",
  ACTIVE: "ACTIVE",
  ARCHIVED: "ARCHIVED",
} as const;
export type BomStatus = (typeof BOM_STATUS)[keyof typeof BOM_STATUS];

export const BOM_STATUS_LABEL: Record<BomStatus, string> = {
  DRAFT: "Draft version",
  ACTIVE: "In use",
  ARCHIVED: "Superseded",
};

export const VOUCHER_TYPE = {
  IMPORT_MATERIAL: "IMPORT_MATERIAL",
  IMPORT_OTHER: "IMPORT_OTHER",
  PRODUCTION_RETURN: "PRODUCTION_RETURN",
  PRODUCTION_RECEIPT: "PRODUCTION_RECEIPT",
  EXPORT_PRODUCT: "EXPORT_PRODUCT",
  EXPORT_PROCESSING: "EXPORT_PROCESSING",
  EXPORT_OTHER: "EXPORT_OTHER",
} as const;
export type VoucherType = (typeof VOUCHER_TYPE)[keyof typeof VOUCHER_TYPE];

export const VOUCHER_TYPE_LABEL: Record<VoucherType, string> = {
  IMPORT_MATERIAL: "Purchase receipt",
  PRODUCTION_RETURN: "Return from production",
  PRODUCTION_RECEIPT: "Receive from production",
  IMPORT_OTHER: "Other receipt",
  EXPORT_PRODUCT: "Sale issue",
  EXPORT_PROCESSING: "Production issue",
  EXPORT_OTHER: "Other issue",
} as const;

export const VOUCHER_STATUS = {
  DRAFT: "DRAFT",
  CONFIRMED: "CONFIRMED",
  CANCELLED: "CANCELLED",
} as const;
export type VoucherStatus = (typeof VOUCHER_STATUS)[keyof typeof VOUCHER_STATUS];

export const VOUCHER_STATUS_LABEL: Record<VoucherStatus, string> = {
  DRAFT: "Draft",
  CONFIRMED: "Confirmed",
  CANCELLED: "Cancelled",
};

export const VOUCHER_RULES: Record<
  VoucherType,
  { direction: "IN" | "OUT"; capability?: ItemCapability; prefix: "PN" | "PX" | "SX" }
> = {
  IMPORT_MATERIAL: { direction: "IN", capability: ITEM_CAPABILITY.PURCHASE, prefix: "PN" },
  PRODUCTION_RETURN: { direction: "IN", capability: ITEM_CAPABILITY.CONSUME, prefix: "PN" },
  PRODUCTION_RECEIPT: {
    direction: "IN",
    capability: ITEM_CAPABILITY.MANUFACTURE,
    prefix: "SX",
  },
  IMPORT_OTHER: { direction: "IN", capability: ITEM_CAPABILITY.PURCHASE, prefix: "PN" },
  EXPORT_PRODUCT: { direction: "OUT", capability: ITEM_CAPABILITY.SELL, prefix: "PX" },
  EXPORT_PROCESSING: {
    direction: "OUT",
    capability: ITEM_CAPABILITY.CONSUME,
    prefix: "PX",
  },
  EXPORT_OTHER: {
    direction: "OUT",
    prefix: "PX",
  },
};

export function voucherAllowsItem(
  item: { category: ItemCategory; capabilities?: Partial<ItemCapabilities> },
  voucherType: VoucherType,
) {
  const capability = VOUCHER_RULES[voucherType].capability;
  return !capability || itemHasCapability(item, capability);
}

export const ROLE = {
  ADMIN: "ADMIN", // Everything, including user management
  MANAGER: "MANAGER", // Master data, BOM, vouchers (incl. cancel), reports
  STOREKEEPER: "STOREKEEPER", // Create / confirm vouchers, manage items, read the rest
  VIEWER: "VIEWER", // Read only
} as const;
export type Role = (typeof ROLE)[keyof typeof ROLE];

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Administrator",
  MANAGER: "Manager",
  STOREKEEPER: "Storekeeper",
  VIEWER: "Viewer",
};

export const PRODUCTION_ORDER_STATUS = {
  PLANNED: "PLANNED",
  RUNNING: "RUNNING",
  PAUSED: "PAUSED",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
} as const;
export type ProductionOrderStatus = (typeof PRODUCTION_ORDER_STATUS)[keyof typeof PRODUCTION_ORDER_STATUS];

export const PRODUCTION_ORDER_STATUS_LABEL: Record<ProductionOrderStatus, string> = {
  PLANNED: "Planned",
  RUNNING: "In production",
  PAUSED: "Paused",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

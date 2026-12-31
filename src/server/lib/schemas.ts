import { z } from "zod";

import {
  BOM_STATUS,
  DEFAULT_BOM_SCRAP_PERCENT,
  DEFAULT_RECONCILIATION_TOLERANCE_PERCENT,
  ITEM_CAPABILITY,
  ITEM_CATEGORY,
  isQuantityValidForUnit,
  PRODUCTION_ORDER_BATCH_LIMIT,
  PRODUCTION_ORDER_STATUS,
  QTY_MAX_DECIMAL_PLACES,
  ROLE,
  SALE_PRODUCTION_LINE_NAMES,
  VOUCHER_ISSUE_REASONS,
  VOUCHER_REMARK_UNIT,
  VOUCHER_STATUS,
  VOUCHER_TYPE,
} from "@/lib/wms/constants";

// Note: files marked "use server" may only export async functions, so schemas live here.
const enumOf = <T extends Record<string, string>>(o: T) => z.enum(Object.values(o) as [T[keyof T], ...T[keyof T][]]);
const issueReasons = Object.keys(VOUCHER_ISSUE_REASONS) as [
  keyof typeof VOUCHER_ISSUE_REASONS,
  ...(keyof typeof VOUCHER_ISSUE_REASONS)[],
];
const quantitySchema = (maxDecimalPlaces: number) =>
  z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().regex(new RegExp(`^\\d+(\\.\\d{1,${maxDecimalPlaces}})?$`), "Invalid quantity"));

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
/** Quantities travel as strings to avoid float errors. Up to 10 decimals. */
export const qty = quantitySchema(QTY_MAX_DECIMAL_PLACES);
const bomQty = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(z.string().regex(/^\d+(\.\d+)?$/, "Invalid quantity"));
export const password = z.string().min(8, "At least 8 characters").max(72); // 72 = bcrypt input limit
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const periodStr = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM");

export const loginSchema = z.object({ username: z.string().min(1).max(50), password: z.string().min(1).max(72) });
export const changePasswordSchema = z.object({ current: z.string().min(1).max(72), next: password });

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/),
  name: z.string().trim().min(1).max(100),
  role: enumOf(ROLE),
  password,
});
export const updateUserSchema = z.object({ role: enumOf(ROLE).optional(), isActive: z.boolean().optional() });

const itemBaseSchema = z.object({
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(200),
  spec: z.string().trim().max(100).optional(),
  productionLine: z.string().trim().max(100).optional(),
  price: z
    .string()
    .trim()
    .max(100)
    .regex(/^\d+(\.\d{1,2})?$/)
    .optional(),
  category: enumOf(ITEM_CATEGORY),
  capabilities: z
    .object({
      purchase: z.boolean(),
      sell: z.boolean(),
      manufacture: z.boolean(),
      consume: z.boolean(),
    })
    .refine((capabilities) => Object.values(capabilities).some(Boolean), "Select at least one capability")
    .optional(),
  unit: z.string().trim().min(1).max(20),
  minStock: qty.default("0"),
  excludeFromReconciliation: z.boolean().default(false),
  packSize: z.string().trim().max(100).optional(),
  note: z.string().trim().max(500).optional(),
});

export const itemCreateSchema = itemBaseSchema.superRefine(({ category, capabilities, unit, minStock }, ctx) => {
  if (!isQuantityValidForUnit(minStock, unit)) {
    ctx.addIssue({ code: "custom", message: "Quantity has more decimal places than allowed", path: ["minStock"] });
  }
  if (category === "MATERIAL" && capabilities?.sell) {
    ctx.addIssue({ code: "custom", message: "MATERIAL items cannot be sold", path: ["capabilities", "sell"] });
  }
});
export const itemUpdateSchema = itemBaseSchema
  .partial()
  .superRefine(({ category, capabilities, unit, minStock }, ctx) => {
    if (unit !== undefined && minStock !== undefined && !isQuantityValidForUnit(minStock, unit)) {
      ctx.addIssue({ code: "custom", message: "Quantity has more decimal places than allowed", path: ["minStock"] });
    }
    if (category === "MATERIAL" && capabilities?.sell) {
      ctx.addIssue({ code: "custom", message: "MATERIAL items cannot be sold", path: ["capabilities", "sell"] });
    }
  });
export const itemFilterSchema = z.object({
  category: enumOf(ITEM_CATEGORY).optional(),
  categories: z.array(enumOf(ITEM_CATEGORY)).min(1).optional(),
  capability: enumOf(ITEM_CAPABILITY).optional(),
  productionLine: z.string().trim().min(1).max(100).optional(),
  q: z.string().trim().max(100).optional(),
  includeInactive: z.boolean().default(false),
  inactiveOnly: z.boolean().default(false),
});
export const itemPageFilterSchema = itemFilterSchema.extend({
  excludeIds: z.array(objectId).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const itemPriceCreateSchema = z.object({
  itemId: objectId,
  price: z
    .string()
    .trim()
    .max(100)
    .regex(/^\d+(\.\d{1,2})?$/, "Invalid price"),
  effectiveFrom: ymd,
  note: z.string().trim().max(500).optional(),
});
export const itemPriceFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  itemId: objectId.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const bomComponentsSchema = z
  .array(
    z.object({
      itemId: objectId,
      quantity: bomQty,
      scrapPercent: z.number().min(0).max(100).default(DEFAULT_BOM_SCRAP_PERCENT),
      note: z.string().trim().max(300).optional(),
    }),
  )
  .max(500); // empty drafts are allowed; activation rejects empty BOMs (BOM_EMPTY)

export const voucherDraftSchema = z.object({
  type: enumOf(VOUCHER_TYPE),
  voucherDate: z.coerce.date(),
  documentNumber: z.string().trim().max(100).optional(),
  issueReason: z.enum(issueReasons).optional(),
  batchNote: z.string().trim().max(200).optional(),
  note: z.string().trim().max(1000).optional(),
  lines: z
    .array(
      z.object({
        itemId: objectId,
        quantity: qty,
        remarkQuantity: qty.optional(),
        remarkText: z.string().trim().max(300).optional(),
        remarkUnit: enumOf(VOUCHER_REMARK_UNIT).optional(),
        note: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(500),
});

export const voucherFilterSchema = z.object({
  direction: z.enum(["IN", "OUT"]).optional(),
  type: enumOf(VOUCHER_TYPE).optional(),
  status: enumOf(VOUCHER_STATUS).optional(),
  period: periodStr.optional(),
  search: z.string().trim().max(50).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

const productionLinesSchema = z
  .array(
    z.object({
      itemId: objectId,
      quantity: qty,
    }),
  )
  .min(1)
  .max(500)
  .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, {
    message: "Production lines contain a duplicate item",
  });

export const productionOrderCreateSchema = z.object({
  productId: objectId,
  plannedQuantity: qty,
  productionLine: z.enum(SALE_PRODUCTION_LINE_NAMES).optional(),
  note: z.string().trim().max(1000).optional(),
});
export const productionOrderNoteSchema = z.object({
  note: productionOrderCreateSchema.shape.note.unwrap(),
});
export const productionOrderBatchCreateSchema = z.object({
  productionLine: z.enum(SALE_PRODUCTION_LINE_NAMES),
  note: z.string().trim().max(1000).optional(),
  orders: z
    .array(productionOrderCreateSchema.pick({ productId: true, plannedQuantity: true }))
    .min(1)
    .max(PRODUCTION_ORDER_BATCH_LIMIT),
});
export const productionOrderFilterSchema = z.object({
  status: enumOf(PRODUCTION_ORDER_STATUS).optional(),
  productionLine: z.enum(SALE_PRODUCTION_LINE_NAMES).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const productionOrderStatusSchema = z.object({
  status: enumOf(PRODUCTION_ORDER_STATUS),
  reason: z.string().trim().min(1).max(500).optional(),
});
export const productionIssueSchema = z.object({
  voucherDate: z.coerce.date(),
  lines: productionLinesSchema,
});
export const productionReturnSchema = productionIssueSchema;
export const productionReceiptSchema = z.object({
  voucherDate: z.coerce.date(),
  quantity: qty,
  consumptions: productionLinesSchema,
});

export const bomFilterSchema = z.object({ outputItemId: objectId.optional(), status: enumOf(BOM_STATUS).optional() });
export const bomPageFilterSchema = bomFilterSchema.extend({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const stockSummarySchema = z.object({ from: ymd, to: ymd, category: enumOf(ITEM_CATEGORY).optional() });
export const stockSummaryPageSchema = stockSummarySchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const reportDateRangeSchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
});
const saleAmountPeriodSchema = z.object({ period: periodStr });
export const saleAmountSchema = saleAmountPeriodSchema;
export const saleAmountExportSchema = saleAmountPeriodSchema;
export const purchaseSalesSchema = reportDateRangeSchema.refine((value) => value.from <= value.to, {
  path: ["to"],
  message: "End date must be on or after start date",
});
export const reconciliationSchema = z.object({
  period: periodStr,
  tolerancePercent: z.number().min(0).max(100).default(DEFAULT_RECONCILIATION_TOLERANCE_PERCENT),
  onlyAbnormal: z.boolean().default(false),
});
export const reconciliationPageSchema = reconciliationSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const currentStockSchema = z.object({
  category: enumOf(ITEM_CATEGORY).optional(),
  lowOnly: z.boolean().default(false),
  q: z.string().trim().max(100).optional(),
});
export const currentStockPageSchema = currentStockSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const stockCardSchema = z.object({ itemId: objectId, from: ymd, to: ymd });

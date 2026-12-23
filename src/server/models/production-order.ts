import { type Model, model, models, Schema, Types } from "mongoose";

import { PRODUCTION_ORDER_STATUS, type ProductionOrderStatus } from "@/lib/wms/constants";

export type { ProductionOrderStatus };
export { PRODUCTION_ORDER_STATUS };

export interface IProductionOrderMaterial {
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: string;
  unit: string;
  plannedQuantity: Types.Decimal128;
  issuedQuantity: Types.Decimal128;
  returnedQuantity: Types.Decimal128;
  consumedQuantity: Types.Decimal128;
}

export interface IProductionOrder {
  _id: Types.ObjectId;
  orderNo: string;
  productId: Types.ObjectId;
  productCode: string;
  productName: string;
  productionLine?: string;
  unit: string;
  plannedQuantity: Types.Decimal128;
  completedQuantity: Types.Decimal128;
  status: ProductionOrderStatus;
  bomId: Types.ObjectId;
  bomVersion: number;
  materials: IProductionOrderMaterial[];
  note?: string;
  pauseReason?: string;
  cancelReason?: string;
  startedAt?: Date;
  pausedAt?: Date;
  completedAt?: Date;
  cancelledAt?: Date;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const decimalZero = () => Types.Decimal128.fromString("0");

const MaterialSchema = new Schema<IProductionOrderMaterial>(
  {
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    itemCode: { type: String, required: true },
    itemName: { type: String, required: true },
    unit: { type: String, required: true },
    plannedQuantity: { type: Schema.Types.Decimal128, required: true },
    issuedQuantity: { type: Schema.Types.Decimal128, required: true, default: decimalZero },
    returnedQuantity: { type: Schema.Types.Decimal128, required: true, default: decimalZero },
    consumedQuantity: { type: Schema.Types.Decimal128, required: true, default: decimalZero },
  },
  { _id: false },
);

const ProductionOrderSchema = new Schema<IProductionOrder>(
  {
    orderNo: { type: String, required: true, unique: true },
    productId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    productCode: { type: String, required: true },
    productName: { type: String, required: true },
    productionLine: { type: String, trim: true, maxlength: 100 },
    unit: { type: String, required: true },
    plannedQuantity: { type: Schema.Types.Decimal128, required: true },
    completedQuantity: { type: Schema.Types.Decimal128, required: true, default: decimalZero },
    status: { type: String, enum: Object.values(PRODUCTION_ORDER_STATUS), required: true },
    bomId: { type: Schema.Types.ObjectId, ref: "Bom", required: true },
    bomVersion: { type: Number, required: true, min: 1 },
    materials: { type: [MaterialSchema], default: [] },
    note: { type: String, trim: true, maxlength: 1000 },
    pauseReason: { type: String, trim: true, maxlength: 500 },
    cancelReason: { type: String, trim: true, maxlength: 500 },
    startedAt: Date,
    pausedAt: Date,
    completedAt: Date,
    cancelledAt: Date,
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

ProductionOrderSchema.pre("validate", function () {
  const ids = this.materials.map((line) => String(line.itemId));
  if (new Set(ids).size !== ids.length) throw new Error("PRODUCTION_ORDER_DUPLICATE_ITEM");
  if (Number(this.plannedQuantity.toString()) <= 0) throw new Error("QTY_MUST_BE_POSITIVE");
});

ProductionOrderSchema.index({ status: 1, createdAt: -1 });
ProductionOrderSchema.index({ productId: 1, status: 1 });
ProductionOrderSchema.index({ status: 1, "materials.itemId": 1 });

export const ProductionOrder: Model<IProductionOrder> =
  models.ProductionOrder || model<IProductionOrder>("ProductionOrder", ProductionOrderSchema);

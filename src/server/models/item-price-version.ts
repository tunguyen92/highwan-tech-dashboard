import { type Model, model, models, Schema, type Types } from "mongoose";

export interface IItemPriceVersion {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  price: Types.Decimal128;
  effectiveFrom: Date;
  note?: string;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ItemPriceVersionSchema = new Schema<IItemPriceVersion>(
  {
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    price: { type: Schema.Types.Decimal128, required: true },
    effectiveFrom: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 500 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

ItemPriceVersionSchema.index({ itemId: 1, effectiveFrom: 1 }, { unique: true });
ItemPriceVersionSchema.index({ effectiveFrom: 1, itemId: 1 });

export const ItemPriceVersion: Model<IItemPriceVersion> =
  models.ItemPriceVersion || model<IItemPriceVersion>("ItemPriceVersion", ItemPriceVersionSchema);

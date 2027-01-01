import mongoose, { Types } from "mongoose";

import { toYmd, ymdToDate } from "@/lib/wms/format";

type LegacyItem = {
  _id: Types.ObjectId;
  price: Types.Decimal128;
  createdAt: Date;
};

type PriceVersion = {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  price: Types.Decimal128;
  effectiveFrom: Date;
  createdAt: Date;
  updatedAt: Date;
  note?: string;
};

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");

  const host = new URL(uri).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const isLocal = ["localhost", "127.0.0.1", "::1"].includes(host);
  const apply = process.argv.includes("--apply");
  if (apply && !isLocal && !process.argv.includes("--confirm-remote-db")) {
    throw new Error("Refusing to modify a remote MongoDB target without --confirm-remote-db.");
  }
  console.log(`MongoDB target: ${isLocal ? "local" : "remote"}; mode: ${apply ? "apply" : "dry run"}`);

  await mongoose.connect(uri, { autoIndex: false, bufferCommands: false });
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error("MongoDB connection is not available");
    const items = db.collection<LegacyItem>("items");
    const versions = db.collection<PriceVersion>("itempriceversions");
    const legacyItems = await items.find({ price: { $exists: true } }).toArray();
    const now = new Date();

    for (const item of legacyItems) {
      if (!(item.price instanceof Types.Decimal128)) throw new Error(`Invalid legacy price for item ${item._id}`);
      if (!(item.createdAt instanceof Date) || Number.isNaN(item.createdAt.getTime())) {
        throw new Error(`Invalid creation date for item ${item._id}`);
      }
      if (ymdToDate(toYmd(item.createdAt)) > now) throw new Error(`Future creation date for item ${item._id}`);
    }

    const existing = await versions
      .find({ itemId: { $in: legacyItems.map((item) => item._id) } })
      .sort({ itemId: 1, effectiveFrom: -1, _id: -1 })
      .toArray();
    const currentPrices = new Map<string, PriceVersion>();
    for (const version of existing) {
      if (!(version.effectiveFrom instanceof Date) || Number.isNaN(version.effectiveFrom.getTime())) {
        throw new Error(`Invalid effective date for price version ${version._id}`);
      }
      if (!(version.price instanceof Types.Decimal128)) throw new Error(`Invalid price version ${version._id}`);
      const key = String(version.itemId);
      if (version.effectiveFrom <= now && !currentPrices.has(key)) currentPrices.set(key, version);
    }
    const itemsWithVersions = new Set(existing.map((version) => String(version.itemId)));
    const missing = legacyItems.filter((item) => !itemsWithVersions.has(String(item._id)));
    for (const item of legacyItems) {
      if (itemsWithVersions.has(String(item._id)) && !currentPrices.has(String(item._id))) {
        throw new Error(`No current price version for item ${item._id}`);
      }
    }

    console.log(`Legacy prices: ${legacyItems.length}; existing histories: ${legacyItems.length - missing.length}`);
    console.log(`Initial versions to create: ${missing.length}; existing versions remain authoritative.`);
    if (!apply || legacyItems.length === 0) return;

    if (missing.length > 0) {
      await versions.bulkWrite(
        missing.map((item) => {
          const effectiveFrom = ymdToDate(toYmd(item.createdAt));
          return {
            updateOne: {
              filter: { itemId: item._id, effectiveFrom },
              update: {
                $setOnInsert: {
                  itemId: item._id,
                  price: item.price,
                  effectiveFrom,
                  note: "Giá hiện có trước khi bật quản lý lịch sử giá.",
                  createdAt: now,
                  updatedAt: now,
                },
              },
              upsert: true,
            },
          };
        }),
        { ordered: true },
      );
    }

    const currentItemIds = await versions.distinct("itemId", {
      itemId: { $in: legacyItems.map((item) => item._id) },
      effectiveFrom: { $lte: now },
    });
    const currentIds = new Set(currentItemIds.map(String));
    if (legacyItems.some((item) => !currentIds.has(String(item._id)))) {
      throw new Error("Migration stopped: not every legacy item has a current price version.");
    }

    const inserted = await versions
      .find({ itemId: { $in: missing.map((item) => item._id) }, effectiveFrom: { $lte: now } })
      .toArray();
    const insertedByItem = new Map(inserted.map((version) => [String(version.itemId), version]));
    for (const item of missing) {
      const version = insertedByItem.get(String(item._id));
      if (
        !version ||
        version.price.toString() !== item.price.toString() ||
        version.effectiveFrom.getTime() !== ymdToDate(toYmd(item.createdAt)).getTime()
      ) {
        throw new Error(`Migration stopped: initial price verification failed for item ${item._id}.`);
      }
    }

    const result = await items.bulkWrite(
      legacyItems.map((item) => ({
        updateOne: { filter: { _id: item._id, price: item.price }, update: { $unset: { price: "" } } },
      })),
      { ordered: true },
    );
    if (result.matchedCount !== legacyItems.length) {
      throw new Error(`Migration stopped: only ${result.matchedCount}/${legacyItems.length} legacy prices matched.`);
    }
    const remaining = await items.countDocuments({ price: { $exists: true } });
    if (remaining !== 0) throw new Error(`Migration incomplete: ${remaining} items still have a legacy price.`);
    console.log(`Migration complete: removed ${result.modifiedCount} legacy prices; remaining: ${remaining}.`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Item price migration failed.");
  process.exitCode = 1;
});

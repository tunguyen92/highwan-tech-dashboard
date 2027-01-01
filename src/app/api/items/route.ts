import { type NextRequest, NextResponse } from "next/server";

import { can } from "@/lib/wms/permissions";
import { getCurrentUser } from "@/server/lib/auth";
import { withCurrentItemPrices } from "@/server/lib/item-price-service";
import { listItemsPage } from "@/server/lib/item-service";
import { itemPageFilterSchema } from "@/server/lib/schemas";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const includeInactiveParam = params.get("includeInactive");
  if (includeInactiveParam !== null && !["true", "false"].includes(includeInactiveParam)) {
    return NextResponse.json({ error: "includeInactive must be true or false" }, { status: 400 });
  }
  const inactiveOnlyParam = params.get("inactiveOnly");
  if (inactiveOnlyParam !== null && !["true", "false"].includes(inactiveOnlyParam)) {
    return NextResponse.json({ error: "inactiveOnly must be true or false" }, { status: 400 });
  }

  const parsed = itemPageFilterSchema.safeParse({
    category: params.get("category") ?? undefined,
    capability: params.get("capability") ?? undefined,
    q: params.get("q") ?? undefined,
    includeInactive: includeInactiveParam === null || includeInactiveParam === "true",
    inactiveOnly: inactiveOnlyParam === "true",
    page: params.get("page") ?? undefined,
    pageSize: params.get("pageSize") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query parameters", details: parsed.error.flatten() }, { status: 400 });
  }

  const user = await getCurrentUser();
  const result = await listItemsPage(parsed.data);

  const canReadPrice = user !== null && can(user.role, "item:price:read");
  const pricedRows = canReadPrice ? await withCurrentItemPrices(result.rows) : result.rows;
  const rows = pricedRows.map((item) => {
    if (!("price" in item)) {
      return { ...item, _id: String(item._id), minStock: item.minStock.toString() };
    }
    const { price, ...itemData } = item;
    return {
      ...itemData,
      _id: String(item._id),
      minStock: item.minStock.toString(),
      ...(canReadPrice && price ? { price: price.toString() } : {}),
    };
  });

  return NextResponse.json({ ...result, rows });
}

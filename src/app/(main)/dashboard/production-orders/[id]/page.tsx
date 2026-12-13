import type { Metadata } from "next";

import { getServerT } from "@/lib/i18n/server";

import { ProductionOrderDetail } from "../_components/production-order-detail";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: t("Production order") };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductionOrderDetail orderId={id} />;
}

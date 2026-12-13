import type { Metadata } from "next";

import { getServerT } from "@/lib/i18n/server";

import { ProductionOrdersScreen } from "./_components/production-orders-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: t("Production orders") };
}

export default function Page() {
  return <ProductionOrdersScreen />;
}

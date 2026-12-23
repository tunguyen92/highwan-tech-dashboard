import type { Metadata } from "next";

import { getServerT } from "@/lib/i18n/server";

import { PricesScreen } from "./_components/prices-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: t("Finished product prices") };
}

export default function Page() {
  return <PricesScreen />;
}

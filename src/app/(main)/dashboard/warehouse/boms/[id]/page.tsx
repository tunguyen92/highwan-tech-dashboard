import { notFound, redirect } from "next/navigation";

import { Types } from "mongoose";
import type { Metadata } from "next";

import { getServerT } from "@/lib/i18n/server";
import { can } from "@/lib/wms/permissions";
import { getCurrentUser } from "@/server/lib/auth";
import { getBomDetail } from "@/server/lib/bom-service";

import { BomEditor } from "./_components/bom-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: t("BOM details") };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "bom:read")) redirect("/unauthorized");

  const { id } = await params;
  if (!Types.ObjectId.isValid(id)) notFound();

  const bom = await getBomDetail(id);
  if (!bom) notFound();

  return <BomEditor bomId={id} initialBom={bom} />;
}

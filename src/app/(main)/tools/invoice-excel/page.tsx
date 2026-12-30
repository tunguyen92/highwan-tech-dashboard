import type { Metadata } from "next";

import { getServerT } from "@/lib/i18n/server";

import { InvoiceExcel } from "./_components/invoice-excel";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return {
    title: t("PDF invoices to Excel"),
    description: t("Extract invoice information from PDF files and export it to Excel."),
    alternates: { canonical: "/tools/invoice-excel" },
  };
}

export default async function Page() {
  const t = await getServerT();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl leading-none tracking-tight">{t("PDF invoices to Excel")}</h1>
        <p className="text-muted-foreground text-sm">
          {t("Extract invoice information from PDF files and export it to Excel.")}
        </p>
      </div>
      <InvoiceExcel />
    </div>
  );
}

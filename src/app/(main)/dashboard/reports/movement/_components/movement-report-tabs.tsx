"use client";

import { useState } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/lib/i18n/provider";
import { firstDayOfMonthYmd, todayYmd } from "@/lib/wms/format";

import { MovementReport } from "./movement-report";
import { PurchaseSalesReport } from "./purchase-sales-report";

export function MovementReportTabs() {
  const t = useT();
  const [from, setFrom] = useState(firstDayOfMonthYmd());
  const [to, setTo] = useState(todayYmd());
  const dates = { from, to, setFrom, setTo };

  return (
    <Tabs defaultValue="stock">
      <TabsList className="gap-2">
        <TabsTrigger value="stock">{t("Stock in / out / balance")}</TabsTrigger>
        <TabsTrigger value="purchase-sales">{t("Purchases / sales")}</TabsTrigger>
      </TabsList>
      <TabsContent value="stock">
        <MovementReport {...dates} />
      </TabsContent>
      <TabsContent value="purchase-sales">
        <PurchaseSalesReport {...dates} />
      </TabsContent>
    </Tabs>
  );
}

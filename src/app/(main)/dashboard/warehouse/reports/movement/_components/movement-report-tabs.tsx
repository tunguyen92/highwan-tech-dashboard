"use client";

import { useState } from "react";

import { firstDayOfMonthYmd, todayYmd } from "@/lib/wms/format";

import { MovementReport } from "./movement-report";

export function MovementReportTabs() {
  const [from, setFrom] = useState(firstDayOfMonthYmd());
  const [to, setTo] = useState(todayYmd());
  const dates = { from, to, setFrom, setTo };

  return <MovementReport {...dates} />;
}

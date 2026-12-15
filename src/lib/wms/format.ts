import Decimal from "decimal.js";

import type { Locale } from "@/lib/i18n/config";

const TZ = "Asia/Ho_Chi_Minh";

let currentLocale: Locale = "vi";
export function setFormatLocale(locale: Locale) {
  currentLocale = locale;
}
export const getFormatLocale = () => currentLocale;

const DATE_LOCALE = "en-GB";
const SEPARATORS: Record<Locale, { group: string; decimal: string }> = {
  vi: { group: ".", decimal: "," },
  en: { group: ",", decimal: "." },
  ko: { group: ",", decimal: "." },
};

/** Quantities arrive as exact decimal strings. Format with locale grouping without float math. */
export function formatQty(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  let plain: string;
  try {
    plain = new Decimal(value).toFixed();
  } catch {
    return String(value);
  }

  const { group, decimal } = SEPARATORS[currentLocale];
  const negative = plain.startsWith("-");
  const [int, frac] = (negative ? plain.slice(1) : plain).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${negative ? "-" : ""}${grouped}${frac ? `${decimal}${frac}` : ""}`;
}

/** Prices use dots for grouping and commas for fractional digits in every locale. */
export function formatPrice(value: string | null | undefined): string {
  if (!value) return "";
  const [integer, fraction] = value.split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return fraction === undefined ? grouped : `${grouped},${fraction}`;
}

/** Converts grouped price input back to the canonical dot-decimal string used by the API. */
export function parsePriceInput(value: string): string {
  const cleaned = value.replace(/[^\d.,]/g, "");
  if (!cleaned) return "";

  const separatorIndex = Math.max(cleaned.lastIndexOf("."), cleaned.lastIndexOf(","));
  if (separatorIndex === -1) return cleaned;

  const fraction = cleaned.slice(separatorIndex + 1).replace(/\D/g, "");
  if (fraction.length > 2) return cleaned.replace(/\D/g, "");

  const integer = cleaned.slice(0, separatorIndex).replace(/\D/g, "");
  return `${integer || (fraction ? "0" : "")}.${fraction}`;
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "";
  return new Date(value).toLocaleDateString(DATE_LOCALE, { timeZone: TZ });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "";
  return new Date(value).toLocaleString(DATE_LOCALE, { timeZone: TZ });
}

/** "YYYY-MM-DD" in Vietnam time, as used by <input type="date"> */
export function toYmd(value: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(value));
}

export function formatDateForFilename(value: string | Date): string {
  return toYmd(value).split("-").reverse().join("-");
}

export const todayYmd = () => toYmd(new Date());
export const currentPeriod = () => todayYmd().slice(0, 7);
export const firstDayOfMonthYmd = () => `${currentPeriod()}-01`;

export function saleAmountPeriodRange(period: string, asOf = todayYmd()) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  if (!match) throw new Error("Invalid sale amount period.");

  const year = Number(match[1]);
  const month = Number(match[2]);
  const previousYear = month === 1 ? year - 1 : year;
  const previousMonth = month === 1 ? 12 : month - 1;
  const from = `${previousYear}-${String(previousMonth).padStart(2, "0")}-26`;
  const to = `${match[1]}-${match[2]}-25`;

  return { from, to, displayTo: asOf < to ? asOf : to };
}

/** 00:00 Vietnam time of a "YYYY-MM-DD" date, as a Date (serialized to ISO when sent to the server) */
export const ymdToDate = (ymd: string) => new Date(`${ymd}T00:00:00+07:00`);

/** Keeps digits and one decimal separator; accepts "," as the decimal separator */
export function sanitizeQty(raw: string): string {
  const s = raw.replace(",", ".").replace(/[^\d.]/g, "");
  const i = s.indexOf(".");
  return i === -1 ? s : `${s.slice(0, i + 1)}${s.slice(i + 1).replace(/\./g, "")}`;
}

import type { TextItem } from "pdfjs-dist/types/src/display/api";

export interface Invoice {
  fileName: string;
  invoiceNumber: string;
  date: string;
  seller: string;
  taxId: string;
  description: string;
  beforeTax: string;
  taxRates: string;
  tax: string;
  total: string;
  error?: string;
}

interface Fragment {
  text: string;
  x: number;
  end: number;
  y: number;
}

interface Line {
  fragments: Fragment[];
  text: string;
  y: number;
}

function joinFragments(fragments: Fragment[]): string {
  let text = "";
  let end = -Infinity;
  for (const fragment of fragments) {
    if (text && fragment.x - end > 1.5 && !text.endsWith(" ") && !fragment.text.startsWith(" ")) text += " ";
    text += fragment.text;
    end = Math.max(end, fragment.end);
  }
  return text.replace(/\s+/g, " ").trim();
}

function makeLines(items: TextItem[]): Line[] {
  const lines: Line[] = [];
  for (const item of items) {
    if (!item.str.trim()) continue;
    const fragment = {
      text: item.str,
      x: item.transform[4],
      end: item.transform[4] + item.width,
      y: item.transform[5],
    };
    let line = lines.find((candidate) => Math.abs(candidate.y - fragment.y) < 2);
    if (!line) {
      line = { y: fragment.y, fragments: [], text: "" };
      lines.push(line);
    }
    line.fragments.push(fragment);
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => {
      line.fragments.sort((a, b) => a.x - b.x);
      line.text = joinFragments(line.fragments);
      return line;
    });
}

function money(value: string): string {
  const normalized = value.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  return /^-?\d+(?:\.\d+)?$/.test(normalized) && Number.isFinite(Number(normalized)) ? normalized : "";
}

function lastAmount(text: string): string {
  const match = text.match(/(-?\d[\d.]*?(?:,\d+)?)\s*(?:đ|₫|VND)?\s*$/i);
  return match ? money(match[1]) : "";
}

function amountAfterLabel(lines: Line[], pattern: RegExp): string {
  for (const line of lines) {
    const match = pattern.exec(line.text);
    if (!match) continue;
    const value = lastAmount(line.text.slice(match.index + match[0].length));
    if (value) return value;
  }
  return "";
}

function firstDescription(lines: Line[]): string {
  const header = lines.findIndex((line) => /tên\s+hàng\s*hóa|tên\s+hàng\s*hoá/i.test(line.text));
  if (header < 0) return "";
  const start = lines[header].fragments.find((fragment) => /tên/i.test(fragment.text))?.x;
  if (start === undefined) return "";
  const unitHeader = lines
    .slice(Math.max(0, header - 3), header + 5)
    .flatMap((line) => line.fragments)
    .filter((fragment) => fragment.x > start + 15 && /^(?:đvt|đơn vị(?: tính)?|đơn)$/i.test(fragment.text.trim()))
    .sort((a, b) => a.x - b.x)[0];
  const numberHeader = lines.slice(header + 1, header + 15).find((line) => {
    const numbers = line.fragments.map((fragment) => fragment.text.trim().replace(/[()]/g, ""));
    return numbers.includes("1") && numbers.includes("2") && numbers.includes("3");
  });
  const thirdColumn = numberHeader?.fragments.find((fragment) => fragment.text.trim().replace(/[()]/g, "") === "3");
  let end: number | undefined;
  if (unitHeader) end = unitHeader.x - 9;
  else if (thirdColumn) end = thirdColumn.x - 14;
  if (end === undefined) return "";
  let row = -1;
  let markerX = 0;
  for (let index = header + 1; index < lines.length; index++) {
    const marker = lines[index].fragments.find((fragment) => fragment.x < start && fragment.text.trim() === "1");
    if (!marker) continue;
    if (lines[index] === numberHeader) continue;
    const description = lines[index].fragments.filter((fragment) => fragment.x > marker.x + 5 && fragment.x < end);
    const right = lines[index].fragments.filter((fragment) => fragment.x >= end);
    if (
      right.some((fragment) => /^\d[\d.,]*$/.test(fragment.text.trim())) &&
      (description.some((fragment) => /[a-zÀ-ỹ가-힣]/i.test(fragment.text)) ||
        lines[index - 1]?.fragments.some(
          (fragment) => fragment.x > marker.x + 5 && fragment.x < end && /[a-zÀ-ỹ가-힣]/i.test(fragment.text),
        ))
    ) {
      row = index;
      markerX = marker.x;
      break;
    }
  }
  if (row < 0) return "";
  let first = row;
  while (first > header + 1) {
    const previous = lines[first - 1];
    if (
      previous.fragments.every((fragment) => fragment.x > markerX + 5 && fragment.x < end) &&
      /[a-zÀ-ỹ가-힣]/i.test(previous.text) &&
      !/^(?:tính|gtgt|description|without tax|unit|rate|amount|\()/i.test(previous.text)
    )
      first--;
    else break;
  }
  const second = lines.findIndex(
    (line, index) =>
      index > row &&
      line.fragments.some((fragment) => Math.abs(fragment.x - markerX) < 5 && fragment.text.trim() === "2"),
  );
  const midpoint = second > row ? (lines[row].y + lines[second].y) / 2 : -Infinity;
  let last = row + 1;
  while (last < lines.length && lines[last].y > midpoint) {
    if (/cộng tiền|tổng cộng|tổng tiền|thuế suất/i.test(lines[last].text)) break;
    if (!lines[last].fragments.some((fragment) => fragment.x > markerX + 5 && fragment.x < end)) break;
    last++;
  }
  return lines
    .slice(first, last)
    .map((line) => joinFragments(line.fragments.filter((fragment) => fragment.x > markerX + 5 && fragment.x < end)))
    .filter(Boolean)
    .join(" ");
}

export function parseInvoice(fileName: string, pages: TextItem[][]): Invoice {
  const name = fileName.match(/^(.*)-(\d{10,13})-(\d+)\.pdf$/i);
  const invoice: Invoice = {
    fileName,
    seller: name?.[1]?.trim() ?? "",
    taxId: name?.[2] ?? "",
    invoiceNumber: name?.[3] ?? "",
    date: "",
    description: "",
    beforeTax: "",
    taxRates: "",
    tax: "",
    total: "",
  };
  const pageLines = pages.map(makeLines);
  const lines = pageLines.flat();
  if (!lines.length) return { ...invoice, error: "No readable text in this PDF." };

  const dateLine = lines.find((line) => /ngày/i.test(line.text) && /tháng/i.test(line.text) && /năm/i.test(line.text));
  const date = dateLine?.text.match(
    /ngày\s*(?:\([^)]*\)\s*)?:?\s*(\d{1,2})\s*tháng\s*(?:\([^)]*\)\s*)?:?\s*(\d{1,2})\s*năm\s*(?:\([^)]*\)\s*)?:?\s*(\d{4})/i,
  );
  if (date) invoice.date = `${date[1].padStart(2, "0")}/${date[2].padStart(2, "0")}/${date[3]}`;

  invoice.description = firstDescription(pageLines[0] ?? []);
  const totalLine = [...lines]
    .reverse()
    .find((line) => /tổng cộng(?: tiền thanh toán)?\s*(?:\([^)]*\))?\s*:/i.test(line.text));
  if (totalLine) {
    const amounts = totalLine.text
      .replace(/^.*?tổng cộng(?: tiền thanh toán)?\s*(?:\([^)]*\))?\s*:/i, "")
      .match(/-?\d[\d.]*?(?:,\d+)?(?=\s|$)/g);
    if (amounts?.length === 3) [invoice.beforeTax, invoice.tax, invoice.total] = amounts.map(money);
  }
  invoice.beforeTax ||= amountAfterLabel(
    lines,
    /(?:cộng tiền hàng|tổng tiền trước thuế|cộng tiền chưa có thuế GTGT)(?:\s*\([^)]*\))?\s*:/i,
  );
  invoice.tax ||= amountAfterLabel(lines, /(?:tiền thuế GTGT|cộng tiền thuế)(?:\s*\([^)]*\))?\s*:/i);
  invoice.total ||= amountAfterLabel(
    lines,
    /(?:tổng cộng tiền thanh toán|tổng tiền thanh toán(?: đã có thuế GTGT)?|cộng tiền bán hàng hóa, dịch vụ)(?:\s*\([^)]*\))?\s*:?\s+/i,
  );
  invoice.total ||= amountAfterLabel(lines, /tổng tiền\s*:\s*/i);

  const rates = new Set<string>();
  for (const line of lines) {
    if (/thuế suất|chịu thuế suất/i.test(line.text)) {
      const rate = line.text.match(/\b\d+(?:[.,]\d+)?\s*%/g);
      if (rate && (/\d[\d.]*\s*$/.test(line.text) || /thuế suất GTGT/i.test(line.text))) {
        for (const value of rate) rates.add(value.replace(/\s/g, ""));
      }
      const special = line.text.match(/\b(KKKNT|KCT)\b/i);
      if (special) rates.add(special[1].toUpperCase());
    } else if (line.fragments.some((fragment) => /^\d+(?:[.,]\d+)?\s*%$/.test(fragment.text.trim()))) {
      for (const fragment of line.fragments) {
        if (/^\d+(?:[.,]\d+)?\s*%$/.test(fragment.text.trim())) rates.add(fragment.text.trim().replace(/\s/g, ""));
      }
    }
  }
  invoice.taxRates = [...rates].join(", ");
  return invoice;
}

export async function readInvoice(file: File): Promise<Invoice> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const document = await task.promise;
    const pages: TextItem[][] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      pages.push(content.items.filter((item): item is TextItem => "str" in item));
    }
    return parseInvoice(file.name, pages);
  } finally {
    await task.destroy();
  }
}

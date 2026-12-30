"use client";

import { type DragEvent, useRef, useState } from "react";

import { cn } from "cn";
import { AlertCircle, Download, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";

import { TablePagination } from "@/app/(main)/dashboard/_components/wms/table-pagination";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { downloadExcel } from "@/lib/wms/excel";

import { type Invoice, parseInvoice, readInvoice } from "./invoice-parser";

const columns: { key: keyof Omit<Invoice, "fileName" | "error">; label: string; excel: string }[] = [
  { key: "invoiceNumber", label: "Invoice number", excel: "Số hóa đơn" },
  { key: "date", label: "Invoice date", excel: "Ngày hóa đơn" },
  { key: "seller", label: "Seller name", excel: "Tên Người bán" },
  { key: "taxId", label: "Seller tax ID", excel: "Mã số thuế người bán" },
  { key: "description", label: "Goods and services", excel: "Hàng hóa, dịch vụ" },
  { key: "beforeTax", label: "Amount before tax", excel: "Thành tiền trước thuế" },
  { key: "taxRates", label: "Tax rates", excel: "Thuế suất" },
  { key: "tax", label: "VAT amount", excel: "Thuế GTGT" },
  { key: "total", label: "Total payment", excel: "Tổng thanh toán" },
];

const amountFields = new Set<keyof Invoice>(["beforeTax", "tax", "total"]);
type InvoiceRow = Invoice & { id: number };

function isValidAmount(value: string) {
  return value === "" || (/^-?\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)));
}

function totalsDiffer(invoice: Invoice) {
  const amounts = [invoice.beforeTax, invoice.tax, invoice.total];
  if (amounts.some((value) => !value || !isValidAmount(value))) return false;
  return Math.abs(Number(invoice.beforeTax) + Number(invoice.tax) - Number(invoice.total)) > 0.01;
}

export function InvoiceExcel() {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [processing, setProcessing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(invoices.length / pageSize)));
  const pageOffset = (currentPage - 1) * pageSize;
  const visibleInvoices = invoices.slice(pageOffset, pageOffset + pageSize);

  async function addFiles(files: File[]) {
    if (processing || files.length === 0) return;
    const pdfs = files.filter((file) => file.name.toLowerCase().endsWith(".pdf"));
    if (pdfs.length !== files.length) toast.error(t("Only PDF files are supported."));
    if (!pdfs.length) return;
    setProcessing(true);
    setProgress({ done: 0, total: pdfs.length });
    const results: InvoiceRow[] = [];
    for (const [index, file] of pdfs.entries()) {
      let invoice: Invoice;
      try {
        invoice = await readInvoice(file);
      } catch (error) {
        console.error("[invoice PDF]", file.name, error);
        invoice = { ...parseInvoice(file.name, []), error: "Unable to read this PDF." };
      }
      results.push({ ...invoice, id: nextId.current++ });
      setProgress({ done: index + 1, total: pdfs.length });
    }
    setInvoices((previous) => [...previous, ...results]);
    setProcessing(false);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (!processing) void addFiles(Array.from(event.dataTransfer.files));
  }

  async function exportInvoices() {
    if (invoices.some((invoice) => [...amountFields].some((field) => !isValidAmount(invoice[field] ?? "")))) {
      toast.error(t("Amounts must be numbers using a dot for decimals, without thousands separators."));
      return;
    }
    try {
      await downloadExcel(
        "hoa-don.xlsx",
        ["STT", ...columns.map((column) => column.excel)],
        invoices.map((invoice, index) => [
          index + 1,
          ...columns.map(({ key }) => {
            if (!amountFields.has(key)) return invoice[key];
            return invoice[key] === "" ? null : Number(invoice[key]);
          }),
        ]),
      );
    } catch (error) {
      console.error("[invoice Excel export]", error);
      toast.error(t("Unable to export the Excel file."));
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle>{t("Select PDF invoices")}</CardTitle>
          <CardDescription>{t("File names must follow Seller name-Tax ID-Invoice number.pdf.")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <input
            ref={inputRef}
            id="invoice-pdfs"
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="sr-only"
            disabled={processing}
            onChange={(event) => {
              void addFiles(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
          <label
            htmlFor="invoice-pdfs"
            className={cn(
              "focus-within:ring-ring/50 block cursor-pointer rounded-xl border border-dashed transition-colors focus-within:ring-3 focus-within:outline-none",
              dragging ? "border-primary bg-primary/5" : "border-border bg-muted/20 hover:bg-muted/40",
              processing && "pointer-events-none opacity-60",
            )}
            onDragEnter={(event) => {
              event.preventDefault();
              if (!processing) setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <Empty className="border-0 p-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UploadCloud />
                </EmptyMedia>
                <EmptyTitle>{t("Drag PDF files here or click to select")}</EmptyTitle>
                <EmptyDescription>
                  {t("Only PDFs with selectable text are supported. Files stay in your browser.")}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </label>
          {processing && (
            <div className="flex flex-col gap-2" aria-live="polite">
              <span className="text-sm">{t("Reading {done} of {total} files", progress)}</span>
              <Progress value={(progress.done / progress.total) * 100} aria-label={t("Reading PDF files")} />
            </div>
          )}
        </CardContent>
      </Card>

      {invoices.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("Review invoice data")}</CardTitle>
            <CardDescription>{t("{count} invoices", { count: invoices.length })}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert>
              <AlertCircle />
              <AlertTitle>{t("Check every field before exporting")}</AlertTitle>
              <AlertDescription>
                {t(
                  "PDF layouts vary. Check the extracted data and correct any errors or missing values in the downloaded Excel file.",
                )}
              </AlertDescription>
            </Alert>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("No.")}</TableHead>
                  {columns.map((column) => (
                    <TableHead key={column.key}>{t(column.label)}</TableHead>
                  ))}
                  <TableHead>{t("Notes")}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t("Remove")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleInvoices.map((invoice, index) => (
                  <TableRow key={invoice.id}>
                    <TableCell>{pageOffset + index + 1}</TableCell>
                    {columns.map((column) => (
                      <TableCell
                        key={column.key}
                        className={
                          column.key === "description" ? "max-w-96 min-w-60 break-words whitespace-normal" : undefined
                        }
                      >
                        {invoice[column.key] || "—"}
                      </TableCell>
                    ))}
                    <TableCell className="min-w-48 whitespace-normal">
                      {invoice.error && (
                        <p className="text-destructive text-xs" role="alert">
                          {t(invoice.error)}
                        </p>
                      )}
                      {columns.some((column) => !invoice[column.key].trim()) && (
                        <p className="text-muted-foreground text-xs">{t("Some fields are blank; please check.")}</p>
                      )}
                      {totalsDiffer(invoice) && (
                        <p className="text-destructive text-xs">{t("Amounts do not add up; please check.")}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("Remove {file}", { file: invoice.fileName })}
                        onClick={() => {
                          setInvoices((previous) => previous.filter((row) => row.id !== invoice.id));
                          setPage(Math.min(currentPage, Math.max(1, Math.ceil((invoices.length - 1) / pageSize))));
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination
              page={currentPage}
              pageSize={pageSize}
              total={invoices.length}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              summaryKey="{start}–{end} of {total} records"
              navigationLabel="Record pages"
            />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void exportInvoices()} disabled={processing}>
                <Download data-icon="inline-start" />
                {t("Export to Excel")}
              </Button>
              <Button
                variant="outline"
                disabled={processing}
                onClick={() => {
                  setInvoices([]);
                  setPage(1);
                }}
              >
                {t("Clear all")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

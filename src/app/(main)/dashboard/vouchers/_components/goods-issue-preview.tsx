"use client";

import { useEffect, useRef, useState } from "react";

import { Download, Printer, ZoomIn, ZoomOut } from "lucide-react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/lib/i18n/provider";
import type { VoucherIssueReason } from "@/lib/wms/constants";

import { type PaperLine, VoucherPaper } from "./voucher-paper";

export function GoodsIssuePreview({
  documentNumber,
  date,
  issueReason,
  lines,
  onPrint,
  onDownload,
}: {
  documentNumber: string;
  date: string;
  issueReason: VoucherIssueReason;
  lines: PaperLine[];
  onPrint: () => void;
  onDownload: () => void;
}) {
  const t = useT();
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [previewFitZoom, setPreviewFitZoom] = useState(0.3);
  const [previewZoomStep, setPreviewZoomStep] = useState(0);
  const previewZoom = previewFitZoom * 1.2 ** previewZoomStep;

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const container = previewContainerRef.current;
    const paper = container?.querySelector<HTMLElement>(".voucher-paper");
    if (!container || !paper) return;

    let frame = 0;
    const updateFitZoom = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const zoom = Number.parseFloat(getComputedStyle(paper).zoom) || 1;
        const paperRect = paper.getBoundingClientRect();
        const containerStyle = getComputedStyle(container);
        const horizontalPadding =
          (Number.parseFloat(containerStyle.paddingLeft) || 0) + (Number.parseFloat(containerStyle.paddingRight) || 0);
        const verticalPadding =
          (Number.parseFloat(containerStyle.paddingTop) || 0) + (Number.parseFloat(containerStyle.paddingBottom) || 0);
        const availableWidth = container.clientWidth - horizontalPadding;
        const availableHeight = container.clientHeight - verticalPadding;
        if (paperRect.width <= 0 || paperRect.height <= 0 || availableWidth <= 0 || availableHeight <= 0) return;

        const naturalWidth = paperRect.width / zoom;
        const naturalHeight = paperRect.height / zoom;
        const fitZoom = Math.min(1, (availableWidth * 0.98) / naturalWidth, (availableHeight * 0.98) / naturalHeight);
        setPreviewFitZoom((current) => (Math.abs(current - fitZoom) > 0.001 ? fitZoom : current));
      });
    };

    const observer = new ResizeObserver(updateFitZoom);
    observer.observe(container);
    observer.observe(paper);
    updateFitZoom();

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const paper = (zoom?: number) => (
    <VoucherPaper
      direction="OUT"
      documentNumber={documentNumber}
      date={date}
      issueReason={issueReason}
      lines={lines}
      previewZoom={zoom}
    />
  );

  return (
    <>
      <Card className="min-w-0 gap-0 py-0">
        <CardHeader className="items-center py-4">
          <CardTitle className="self-center">{t("Preview")}</CardTitle>
          <CardAction className="row-span-1 flex flex-wrap items-center justify-end gap-2 self-center">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={t("Zoom out")}
              disabled={previewZoomStep === 0}
              onClick={() => setPreviewZoomStep((current) => current - 1)}
            >
              <ZoomOut data-icon="inline-start" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={t("Zoom in")}
              disabled={previewZoomStep >= 6}
              onClick={() => setPreviewZoomStep((current) => current + 1)}
            >
              <ZoomIn data-icon="inline-start" />
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onPrint}>
              <Printer data-icon="inline-start" />
              {t("Print")}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onDownload}>
              <Download data-icon="inline-start" />
              {t("Download Excel")}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent
          data-voucher-preview
          ref={previewContainerRef}
          className="bg-muted h-[calc(100svh-16rem)] overflow-auto rounded-b-xl p-4"
        >
          {paper(previewZoom)}
        </CardContent>
      </Card>
      {mounted
        ? createPortal(
            <div data-print-root data-print-landscape>
              {paper()}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

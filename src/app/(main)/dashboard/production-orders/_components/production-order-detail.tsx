"use client";

import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrap, unwrapAs } from "@/lib/wms/action-client";
import type { ProductionOrderStatus } from "@/lib/wms/constants";
import { VOUCHER_TYPE_LABEL } from "@/lib/wms/constants";
import { formatDate, formatQty } from "@/lib/wms/format";
import type { ProductionOrderDTO } from "@/lib/wms/types";
import { useLoad } from "@/lib/wms/use-load";
import { changeProductionOrderStatusAction, getProductionOrderAction } from "@/server/actions/production-orders";

import { ConfirmDialog, ReasonDialog } from "../../_components/wms/confirm-dialogs";
import { PageCard } from "../../_components/wms/page-card";
import { ProductionOrderStatusBadge, VoucherStatusBadge } from "../../_components/wms/status-badges";
import { useCan } from "../../_components/wms/user-context";
import { CreateProductionOrderDialog } from "./create-production-order-dialog";
import { ProductionOperationDialog } from "./production-operation-dialog";

type Operation = "ISSUE" | "RETURN" | "RECEIPT";

export function ProductionOrderDetail({ orderId }: { orderId: string }) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const canWrite = useCan("production:write");
  const canConfirm = useCan("voucher:confirm");
  const [operation, setOperation] = useState<Operation | null>(null);
  const [urgentCreating, setUrgentCreating] = useState(false);
  const [reasonStatus, setReasonStatus] = useState<"PAUSED" | "CANCELLED" | null>(null);
  const [completing, setCompleting] = useState(false);
  const {
    data: order,
    loading,
    reload,
  } = useLoad(() => unwrapAs<ProductionOrderDTO>(getProductionOrderAction(orderId)), [orderId]);

  async function changeStatus(status: ProductionOrderStatus, reason?: string) {
    const ok = await unwrap(
      invalidateWmsAfter(changeProductionOrderStatusAction(orderId, { status, reason }), queryClient),
    );
    if (ok === null) return false;
    toast.success(t("Production order updated."));
    reload();
    return true;
  }

  function completedOperation() {
    reload();
  }

  const isRunning = order?.status === "RUNNING";
  const isPaused = order?.status === "PAUSED";
  const isPlanned = order?.status === "PLANNED";

  return (
    <>
      {loading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : !order ? (
        <Alert variant="destructive">
          <AlertTitle>{t("Could not load production order.")}</AlertTitle>
          <AlertDescription>{t("Something went wrong, please try again.")}</AlertDescription>
        </Alert>
      ) : (
        <PageCard
          title={
            <span className="flex flex-wrap items-center gap-2">
              {order.orderNo}
              <span className="text-muted-foreground text-base font-normal">
                {order.productCode} · {order.productName}
              </span>
              <ProductionOrderStatusBadge status={order.status} />
            </span>
          }
          description={
            order.productionLine
              ? t("{line} production line · BOM v{version}", {
                  line: order.productionLine,
                  version: order.bomVersion,
                })
              : t("BOM v{version}", { version: order.bomVersion })
          }
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/production-orders">
                <ArrowLeft /> {t("List")}
              </Link>
            </Button>
          }
        >
          <div className="flex flex-col gap-5 px-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("Status")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <ProductionOrderStatusBadge status={order.status} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("Completed")}</CardTitle>
                </CardHeader>
                <CardContent className="flex items-baseline gap-1">
                  <span className="text-xl font-semibold tabular-nums">{formatQty(order.completedQuantity)}</span>
                  <span className="text-muted-foreground text-sm">
                    / {formatQty(order.plannedQuantity)} {order.unit}
                  </span>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("BOM snapshot")}</CardTitle>
                </CardHeader>
                <CardContent className="text-sm">
                  {order.productCode} v{order.bomVersion}
                </CardContent>
              </Card>
            </div>

            {order.pauseReason ? (
              <Alert>
                <Pause />
                <AlertTitle>{t("Order paused")}</AlertTitle>
                <AlertDescription>{order.pauseReason}</AlertDescription>
              </Alert>
            ) : null}
            {order.cancelReason ? (
              <Alert>
                <XCircle />
                <AlertTitle>{t("Order cancelled")}</AlertTitle>
                <AlertDescription>{order.cancelReason}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {canWrite && isPlanned ? (
                <Button size="sm" onClick={() => void changeStatus("RUNNING")}>
                  <Play data-icon="inline-start" />
                  {t("Start production")}
                </Button>
              ) : null}
              {canWrite && isPaused ? (
                <Button size="sm" onClick={() => void changeStatus("RUNNING")}>
                  <Play data-icon="inline-start" />
                  {t("Resume production")}
                </Button>
              ) : null}
              {canWrite && isRunning ? (
                <Button size="sm" variant="outline" onClick={() => setReasonStatus("PAUSED")}>
                  <Pause data-icon="inline-start" />
                  {t("Pause")}
                </Button>
              ) : null}
              {canWrite && isRunning && order.productionLine ? (
                <Button size="sm" variant="outline" onClick={() => setUrgentCreating(true)}>
                  <RefreshCw data-icon="inline-start" />
                  {t("Change item urgently")}
                </Button>
              ) : null}
              {canConfirm && isRunning ? (
                <>
                  <Button size="sm" variant="outline" onClick={() => setOperation("ISSUE")}>
                    <ArrowUpFromLine data-icon="inline-start" />
                    {t("Issue materials")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setOperation("RECEIPT")}>
                    <ArrowDownToLine data-icon="inline-start" />
                    {t("Receive output")}
                  </Button>
                </>
              ) : null}
              {canConfirm && (isRunning || isPaused) ? (
                <Button size="sm" variant="outline" onClick={() => setOperation("RETURN")}>
                  <ArrowDownToLine data-icon="inline-start" />
                  {t("Return materials")}
                </Button>
              ) : null}
              {canWrite && isRunning ? (
                <Button size="sm" variant="secondary" onClick={() => setCompleting(true)}>
                  <CheckCircle2 data-icon="inline-start" />
                  {t("Complete order")}
                </Button>
              ) : null}
              {canWrite && (isRunning || isPaused || isPlanned) ? (
                <Button size="sm" variant="destructive" onClick={() => setReasonStatus("CANCELLED")}>
                  <XCircle data-icon="inline-start" />
                  {t("Cancel order")}
                </Button>
              ) : null}
            </div>

            <section className="flex flex-col gap-2">
              <div>
                <h3 className="font-medium">{t("On the production line")}</h3>
                <p className="text-muted-foreground text-sm">
                  {t("On the production line = issued − returned to stock − consumed by completed output.")}
                </p>
              </div>
              <div className="overflow-x-auto rounded-lg border">
                <Table className="min-w-2xl">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Material")}</TableHead>
                      <TableHead className="text-right">{t("Planned")}</TableHead>
                      <TableHead className="text-right">{t("Issued")}</TableHead>
                      <TableHead className="text-right">{t("Returned")}</TableHead>
                      <TableHead className="text-right">{t("Consumed")}</TableHead>
                      <TableHead className="text-right">{t("On the production line")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {order.materials.map((line) => (
                      <TableRow key={line.itemId}>
                        <TableCell>
                          <div className="font-medium">{line.itemCode}</div>
                          <div className="text-muted-foreground text-xs">{line.itemName}</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatQty(line.plannedQuantity)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatQty(line.issuedQuantity)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatQty(line.returnedQuantity)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatQty(line.consumedQuantity)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {formatQty(line.wipQuantity)} {line.unit}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>

            <section className="flex flex-col gap-2">
              <h3 className="font-medium">{t("Production vouchers")}</h3>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Voucher no.")}</TableHead>
                      <TableHead>{t("Type")}</TableHead>
                      <TableHead>{t("Date")}</TableHead>
                      <TableHead className="text-right">{t("Lines")}</TableHead>
                      <TableHead>{t("Status")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {order.vouchers.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-muted-foreground h-20 text-center">
                          {t("No production vouchers yet.")}
                        </TableCell>
                      </TableRow>
                    ) : null}
                    {order.vouchers.map((voucher) => (
                      <TableRow key={voucher._id}>
                        <TableCell className="font-medium">{voucher.voucherNo ?? t("(Draft)")}</TableCell>
                        <TableCell>{t(VOUCHER_TYPE_LABEL[voucher.type])}</TableCell>
                        <TableCell>{formatDate(voucher.voucherDate)}</TableCell>
                        <TableCell className="text-right tabular-nums">{voucher.lineCount}</TableCell>
                        <TableCell>
                          <VoucherStatusBadge status={voucher.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>
          </div>
        </PageCard>
      )}

      {order && operation ? (
        <ProductionOperationDialog
          operation={operation}
          order={order}
          open
          onOpenChange={(open) => !open && setOperation(null)}
          onCompleted={completedOperation}
        />
      ) : null}
      {urgentCreating && order?.productionLine ? (
        <CreateProductionOrderDialog
          open
          mode="urgent"
          productionLine={order.productionLine}
          onOpenChange={(open) => !open && setUrgentCreating(false)}
          onCreated={(id) => {
            setUrgentCreating(false);
            router.push(`/dashboard/production-orders/${id}`);
          }}
        />
      ) : null}
      {reasonStatus ? (
        <ReasonDialog
          open
          onOpenChange={(open) => !open && setReasonStatus(null)}
          title={reasonStatus === "PAUSED" ? t("Pause this production order?") : t("Cancel this production order?")}
          description={
            reasonStatus === "PAUSED"
              ? t("Paused orders can return unused materials and can be resumed later.")
              : t(
                  "An order can only be cancelled after all on-production-line materials have been returned or consumed.",
                )
          }
          confirmLabel={reasonStatus === "PAUSED" ? t("Pause") : t("Cancel order")}
          destructive={reasonStatus === "CANCELLED"}
          onConfirm={async (reason) => {
            if (await changeStatus(reasonStatus, reason)) setReasonStatus(null);
          }}
        />
      ) : null}
      <ConfirmDialog
        open={completing}
        onOpenChange={setCompleting}
        title={t("Complete this production order?")}
        description={t(
          "The completed quantity must equal the plan and the on-production-line quantity must be zero. Otherwise, receive or return the remaining quantity first.",
        )}
        confirmLabel={t("Complete order")}
        onConfirm={async () => {
          if (await changeStatus("COMPLETED")) setCompleting(false);
        }}
      />
    </>
  );
}

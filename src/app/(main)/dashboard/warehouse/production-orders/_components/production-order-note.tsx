"use client";

import { useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/provider";
import { invalidateWmsAfter, unwrap } from "@/lib/wms/action-client";
import { updateProductionOrderNoteAction } from "@/server/actions/production-orders";

const schema = z.object({ note: z.string().max(1000) });
type Values = z.infer<typeof schema>;

export function ProductionOrderNote({
  orderId,
  note,
  canWrite,
  onUpdated,
}: {
  orderId: string;
  note?: string;
  canWrite: boolean;
  onUpdated: () => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);

  return (
    <>
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-sm">{t("Notes")}</CardTitle>
          {canWrite ? (
            <CardAction>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil data-icon="inline-start" />
                {t("Edit")}
              </Button>
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent className="max-h-32 overflow-y-auto">
          {note ? (
            <p className="whitespace-pre-wrap wrap-break-word">{note}</p>
          ) : (
            <p className="text-muted-foreground">{t("No notes.")}</p>
          )}
        </CardContent>
      </Card>
      {editing ? (
        <EditNoteDialog orderId={orderId} note={note ?? ""} onClose={() => setEditing(false)} onUpdated={onUpdated} />
      ) : null}
    </>
  );
}

function EditNoteDialog({
  orderId,
  note,
  onClose,
  onUpdated,
}: {
  orderId: string;
  note: string;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { note },
  });
  const { errors, isSubmitting } = form.formState;

  async function submit(values: Values) {
    const result = await unwrap(invalidateWmsAfter(updateProductionOrderNoteAction(orderId, values), queryClient));
    if (result === null) return;
    toast.success(t("Production order updated."));
    onClose();
    onUpdated();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSubmitting) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Edit notes")}</DialogTitle>
          <DialogDescription>{t("Leave blank to remove the notes.")}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={form.handleSubmit(submit)}>
          <FieldGroup>
            <Field data-invalid={!!errors.note}>
              <FieldLabel htmlFor="production-order-note">{t("Notes")}</FieldLabel>
              <Textarea
                id="production-order-note"
                maxLength={1000}
                disabled={isSubmitting}
                aria-invalid={!!errors.note}
                aria-describedby={errors.note ? "production-order-note-error" : undefined}
                {...form.register("note")}
              />
              {errors.note?.message ? (
                <FieldError id="production-order-note-error">{t(errors.note.message)}</FieldError>
              ) : null}
            </Field>
          </FieldGroup>
          <DialogFooter className="mt-5">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Spinner data-icon="inline-start" /> : null}
              {t("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@acurexpress/ui";
import { useNotConnected } from "../not-connected";
import { buttonClass } from "./card";
import { inputClass } from "./fields";

/**
 * Confirmation for destructive or status-changing actions. With `reasonLabel`, a reason is required
 * before confirming. Confirm calls notConnected(); nothing is sent. P1 (docs/specs/shop-partner-p1.md
 * §14.3): with `onConfirm` it runs that instead and closes only when it resolves true.
 */
export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel,
  reasonLabel,
  destructive = true,
  onConfirm,
}: {
  trigger: React.ReactElement;
  title: string;
  description?: string;
  confirmLabel: string;
  reasonLabel?: string;
  destructive?: boolean;
  onConfirm?: (reason: string) => Promise<boolean>;
}) {
  const t = useTranslations("portal.ui");
  const notConnected = useNotConnected();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setReason("");
          setError(false);
        }
      }}
    >
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        {reasonLabel && (
          <div className="mt-3">
            <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">
              {reasonLabel}{" "}
              <span aria-hidden="true" className="text-error">
                *
              </span>
            </label>
            <textarea
              id={id}
              rows={3}
              value={reason}
              aria-invalid={error || undefined}
              aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => {
                setReason(e.target.value);
                if (e.target.value.trim()) setError(false);
              }}
              className={`${inputClass} py-2.5`}
            />
            {error && (
              <p id={`${id}-err`} className="mt-1.5 text-sm font-medium text-error">
                {t("reasonRequired")}
              </p>
            )}
          </div>
        )}
        <div className="mt-3.5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end md:mt-5">
          <AlertDialogCancel className={buttonClass.outline}>{t("cancel")}</AlertDialogCancel>
          <button
            type="button"
            className={destructive ? buttonClass.danger : buttonClass.primary}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => {
              if (reasonLabel && !reason.trim()) {
                setError(true);
                return;
              }
              if (!onConfirm) {
                setOpen(false);
                notConnected();
                return;
              }
              setBusy(true);
              void onConfirm(reason)
                .then((done) => {
                  if (done) setOpen(false);
                })
                .finally(() => setBusy(false));
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

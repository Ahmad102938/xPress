"use client";

import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  InlineAlert,
} from "@acurexpress/ui";
import { reasonValid } from "../errors";

/**
 * A confirm dialog that names the effect, with an optional reason (live count against the minimum).
 * The database checks the reason again.
 */
export function ConfirmDialog({
  trigger,
  title,
  body,
  confirmLabel,
  reasonMinChars,
  pending,
  error,
  onConfirm,
  open: controlled,
  onOpenChange,
}: {
  /** null: opened by its owner through `open`. */
  trigger: ReactNode;
  title: string;
  body: string;
  confirmLabel: string;
  reasonMinChars?: number;
  pending: boolean;
  error: string | null;
  /** Call `close` once the action succeeded. */
  onConfirm: (reason: string, close: () => void) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useTranslations("staffDetail");
  const id = useId();
  const [reason, setReason] = useState("");
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = (next: boolean) => {
    setOwn(next);
    onOpenChange?.(next);
  };
  const close = () => {
    setOpen(false);
    setReason("");
  };
  const needsReason = reasonMinChars !== undefined;
  const ok = !needsReason || reasonValid(reason, reasonMinChars);
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{body}</AlertDialogDescription>
        {needsReason && (
          <div className="mt-2">
            <label htmlFor={`${id}-reason`} className="block text-sm font-semibold">
              {t("reasonLabel")}
            </label>
            <textarea
              id={`${id}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              aria-describedby={`${id}-hint ${id}-count`}
              className="mt-1 w-full rounded-md border border-line p-2"
            />
            <p id={`${id}-hint`} className="text-sm text-muted">
              {t("reasonHint", { min: reasonMinChars })}
            </p>
            <p id={`${id}-count`} aria-live="polite" className="text-sm text-body">
              {t("reasonCount", { count: reason.trim().length, min: reasonMinChars })}
            </p>
          </div>
        )}
        {error && <InlineAlert>{error}</InlineAlert>}
        <div className="mt-3 flex flex-wrap justify-end gap-3 md:mt-4">
          <AlertDialogCancel asChild>
            <Button type="button" variant="outline" className="min-h-11">
              {t("cancel")}
            </Button>
          </AlertDialogCancel>
          <Button
            type="button"
            className="min-h-11"
            disabled={!ok || pending}
            aria-busy={pending}
            onClick={() => onConfirm(reason, close)}
          >
            {pending ? t("pending") : confirmLabel}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

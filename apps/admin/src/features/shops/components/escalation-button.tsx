"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { escalateItem } from "../actions";
import type { EscalationAction } from "../decisions";

/**
 * Escalate to a senior reviewer, or send an escalated item back (docs/specs/shop-partner-p2-staff-alerts-
 * escalation.md §5.2). Both ask for a staff-only reason with the staff minimum length.
 */
export function EscalationButton({
  target,
  id,
  action,
  reasonMinChars,
  subject,
  onDone,
}: {
  target: "change" | "profile";
  id: string;
  action: EscalationAction;
  reasonMinChars: number;
  /** Accessible context, e.g. the change kind. */
  subject?: string;
  onDone?: (message: string) => void;
}) {
  const t = useTranslations("shops.decision");
  const tErr = useTranslations("shops.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const Icon = action === "escalate" ? ShieldAlert : Undo2;
  const label = action === "escalate" ? t("escalate") : t("sendBack");

  const confirm = (reason: string, close: () => void) =>
    start(async () => {
      setError(null);
      const result = await escalateItem({ target, id, action, reason });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      close();
      onDone?.(action === "escalate" ? t("done.escalate") : t("done.send_back"));
      router.refresh();
    });

  return (
    <ConfirmDialog
      trigger={
        <Button
          type="button"
          variant="outline"
          className="min-h-11 gap-2"
          aria-label={subject ? `${label}: ${subject}` : undefined}
        >
          <Icon aria-hidden="true" className="size-4" />
          {label}
        </Button>
      }
      title={action === "escalate" ? t("escalateTitle") : t("sendBackTitle")}
      body={action === "escalate" ? t("escalateBody") : t("sendBackBody")}
      confirmLabel={label}
      reasonMinChars={reasonMinChars}
      pending={pending}
      error={error}
      onConfirm={confirm}
    />
  );
}

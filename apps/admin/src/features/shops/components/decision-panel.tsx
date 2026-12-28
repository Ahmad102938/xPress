"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  CircleCheck,
  PauseCircle,
  PenLine,
  PlayCircle,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card } from "@/lib/ui";
import { decideProfile } from "../actions";
import {
  escalationActionFor,
  profileDecisionsWithEscalation,
  reasonRequired,
  type ProfileDecision,
} from "../decisions";
import { EscalationButton } from "./escalation-button";
import type { EffectiveState } from "../schema";

const ICONS: Record<ProfileDecision, LucideIcon> = {
  approve: CircleCheck,
  request_changes: PenLine,
  pause: PauseCircle,
  resume: PlayCircle,
  reverify: BadgeCheck,
};

/**
 * Shop profile decisions (docs/specs/shop-partner-p1.md §13.2, §7.1): only the actions the database
 * would accept for this state; each confirms in a dialog that names the effect. Reasons are required
 * except for approve, with the staff minimum (staff_reason_min_chars). Shown only with
 * partner.shop.decide; the database refuses the call anyway.
 */
export function ShopDecisionPanel({
  shopId,
  state,
  reasonMinChars,
  escalated = false,
  senior = false,
}: {
  shopId: string;
  state: EffectiveState;
  reasonMinChars: number;
  /** P2: the profile review is with a senior reviewer. */
  escalated?: boolean;
  /** P2: the viewer is a senior reviewer. */
  senior?: boolean;
}) {
  const t = useTranslations("shops.decision");
  const tErr = useTranslations("shops.errors");
  const router = useRouter();
  const id = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const decisions = profileDecisionsWithEscalation(state, escalated, senior);
  const escalation = state === "in_review" ? escalationActionFor(escalated, senior) : null;
  if (decisions.length === 0 && !escalation) return null;

  const confirm = (decision: ProfileDecision, reason: string, close: () => void) =>
    start(async () => {
      setError(null);
      setMessage(null);
      const result = await decideProfile({ shopId, decision, reason });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      close();
      setMessage(t(`done.${decision}`));
      router.refresh();
    });

  return (
    <section aria-labelledby={`${id}-title`} className={cn(card, "p-4 md:p-5")}>
      <h2 id={`${id}-title`} className="text-lg font-bold">
        {t("title")}
      </h2>
      <p className="mt-0.5 text-sm text-body">{t("choose")}</p>
      {message && (
        <p
          role="status"
          className="mt-3 rounded-lg bg-tint-green p-3 text-sm font-semibold text-green-ink"
        >
          {message}
        </p>
      )}
      <div className="mt-3 grid gap-2 md:mt-4">
        {decisions.map((decision) => {
          const Icon = ICONS[decision];
          return (
            <ConfirmDialog
              key={decision}
              trigger={
                <Button
                  type="button"
                  variant={decision === "approve" ? "primary" : "outline"}
                  className="min-h-12 w-full justify-center gap-2"
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {t(decision)}
                </Button>
              }
              title={t(`confirmTitle.${decision}`)}
              body={t(`confirmBody.${decision}`)}
              confirmLabel={t(decision)}
              reasonMinChars={reasonRequired(decision) ? reasonMinChars : undefined}
              pending={pending}
              error={error}
              onConfirm={(reason, close) => confirm(decision, reason, close)}
            />
          );
        })}
        {escalation && (
          <EscalationButton
            target="profile"
            id={shopId}
            action={escalation}
            reasonMinChars={reasonMinChars}
            onDone={setMessage}
          />
        )}
      </div>
    </section>
  );
}

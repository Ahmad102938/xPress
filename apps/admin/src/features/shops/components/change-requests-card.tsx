"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleSlash, GitPullRequestArrow } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { decideChange } from "../actions";
import { valuesText } from "../format";
import type { ChangeRequest } from "../schema";
import { escalationActionFor, mayDecide } from "../decisions";
import { EscalationButton } from "./escalation-button";
import { ChangeStatusLabel, EscalatedLabel } from "./shop-status";

/**
 * Change requests of one shop (docs/specs/shop-partner-p1.md §13.2, §7.2): proposed next to current,
 * Approve (applied at once) or Reject with a reason. Decided requests show what changed and who decided.
 */
export function ChangeRequestsCard({
  requests,
  canDecide,
  reasonMinChars,
  senior = false,
}: {
  requests: ChangeRequest[];
  canDecide: boolean;
  reasonMinChars: number;
  /** P2: the viewer is a senior reviewer (decides escalated items, sends them back). */
  senior?: boolean;
}) {
  const t = useTranslations("shops.detail");
  const tKind = useTranslations("shops.kind");
  const tDecision = useTranslations("shops.decision");
  const tErr = useTranslations("shops.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  // One error per request and action, so a failed approval does not show in the reject dialog.
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const errorFor = (key: string) => (error?.key === key ? error.message : null);
  const [message, setMessage] = useState<string | null>(null);

  const decide = (
    request: ChangeRequest,
    decision: "approve" | "reject",
    reason: string,
    close: () => void,
  ) =>
    start(async () => {
      setError(null);
      const result = await decideChange({ requestId: request.id, decision, reason });
      if (!result.ok) {
        setError({ key: `${request.id}:${decision}`, message: tErr(result.error) });
        return;
      }
      close();
      setMessage(tDecision(`done.${decision}_change`));
      router.refresh();
    });

  const value = (
    values: Record<string, unknown> | null,
    kind: ChangeRequest["kind"],
    fileId: string | null,
  ) => {
    if (kind === "logo") return fileId ? t("attachedFile") : t("empty");
    return valuesText(values) || t("empty");
  };

  return (
    <section
      id="change-requests"
      aria-labelledby="change-requests-title"
      className={cn(card, "scroll-mt-24 p-4 sm:p-6")}
    >
      <h2 id="change-requests-title" className="flex items-center gap-2 text-lg font-bold">
        <GitPullRequestArrow aria-hidden="true" className="size-5 text-brand-blue" />
        {t("requestsTitle")}
      </h2>
      {message && (
        <p
          role="status"
          className="mt-3 rounded-lg bg-tint-green p-3 text-sm font-semibold text-green-ink"
        >
          {message}
        </p>
      )}
      {requests.length === 0 ? (
        <p className="mt-3 text-body">{t("noRequests")}</p>
      ) : (
        <ul className="mt-3 space-y-3 md:mt-4 md:space-y-4">
          {requests.map((request) => {
            const open = request.status === "pending";
            const kind = tKind(request.kind);
            return (
              <li
                key={request.id}
                className={cn(
                  "rounded-xl border border-line p-4",
                  open && "border-brand-blue bg-tint-blue-soft",
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-ink">{kind}</p>
                  <ChangeStatusLabel status={request.status} />
                  {open && request.escalated_at && <EscalatedLabel />}
                  <span className="text-sm text-body">
                    {t("sentOn", { date: formatDateTime(request.created_at) })}
                  </span>
                </div>
                <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-xs font-semibold text-body">{t("proposed")}</dt>
                    <dd className="mt-0.5 break-words text-ink">
                      {value(request.proposed, request.kind, request.file_id)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-semibold text-body">
                      {open ? t("current") : t("previous")}
                    </dt>
                    <dd className="mt-0.5 break-words text-ink">
                      {request.kind === "logo"
                        ? open
                          ? t("photo")
                          : t("empty")
                        : value(open ? request.current : request.previous, request.kind, null)}
                    </dd>
                  </div>
                  <div className="min-w-0 sm:col-span-2">
                    <dt className="text-xs font-semibold text-body">{t("partnerReason")}</dt>
                    <dd className="mt-0.5 break-words whitespace-pre-line text-ink">
                      {request.owner_reason}
                    </dd>
                  </div>
                  {request.decision_reason && (
                    <div className="min-w-0 sm:col-span-2">
                      <dt className="text-xs font-semibold text-body">{t("decisionReason")}</dt>
                      <dd className="mt-0.5 break-words whitespace-pre-line text-ink">
                        {request.decision_reason}
                      </dd>
                    </div>
                  )}
                </dl>
                {request.decided_at && (
                  <p className="mt-2 text-xs text-body">
                    {t("decidedOn", {
                      date: formatDateTime(request.decided_at),
                      name:
                        request.decided_by?.kind === "staff" && request.decided_by.name
                          ? request.decided_by.name
                          : t("actorUnknown"),
                    })}
                  </p>
                )}
                {request.withdrawn_at && (
                  <p className="mt-2 text-xs text-body">
                    {t("withdrawnOn", { date: formatDateTime(request.withdrawn_at) })}
                  </p>
                )}
                {open && request.escalated_at && (
                  <p className="mt-3 rounded-lg bg-tint-cream p-3 text-sm break-words whitespace-pre-line text-ink">
                    {t("escalated", {
                      name:
                        request.escalated_by?.kind === "staff" && request.escalated_by.name
                          ? request.escalated_by.name
                          : t("actorUnknown"),
                      reason: request.escalation_reason ?? "",
                    })}
                    {!senior && <span className="mt-1 block font-semibold">{t("seniorOnly")}</span>}
                  </p>
                )}
                {open && canDecide && (
                  <div className="mt-3 flex flex-wrap gap-2 md:mt-4">
                    {mayDecide(Boolean(request.escalated_at), senior) && (
                      <>
                        <ConfirmDialog
                          trigger={
                            <Button
                              aria-label={`${t("approveChange")}: ${kind}`}
                              type="button"
                              className="min-h-11 gap-2"
                            >
                              <CircleCheck aria-hidden="true" className="size-4" />
                              {t("approveChange")}
                            </Button>
                          }
                          title={tDecision("approveChangeTitle")}
                          body={tDecision("approveChangeBody")}
                          confirmLabel={t("approveChange")}
                          pending={pending}
                          error={errorFor(`${request.id}:approve`)}
                          onConfirm={(_reason, close) => decide(request, "approve", "", close)}
                        />
                        <ConfirmDialog
                          trigger={
                            <Button
                              aria-label={`${t("rejectChange")}: ${kind}`}
                              type="button"
                              variant="outline"
                              className="min-h-11 gap-2"
                            >
                              <CircleSlash aria-hidden="true" className="size-4" />
                              {t("rejectChange")}
                            </Button>
                          }
                          title={tDecision("rejectChangeTitle")}
                          body={tDecision("rejectChangeBody")}
                          confirmLabel={t("rejectChange")}
                          reasonMinChars={reasonMinChars}
                          pending={pending}
                          error={errorFor(`${request.id}:reject`)}
                          onConfirm={(reason, close) => decide(request, "reject", reason, close)}
                        />
                      </>
                    )}
                    {(() => {
                      const action = escalationActionFor(Boolean(request.escalated_at), senior);
                      return action ? (
                        <EscalationButton
                          target="change"
                          id={request.id}
                          action={action}
                          reasonMinChars={reasonMinChars}
                          subject={kind}
                          onDone={setMessage}
                        />
                      ) : null;
                    })()}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

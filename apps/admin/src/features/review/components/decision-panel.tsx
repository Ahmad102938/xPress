"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card } from "@/lib/ui";
import { decide } from "../actions";
import { checklistEntries, entryKey, toReviewItems, type ChecklistEntry } from "../checklist";
import { LIMITS } from "../errors";
import type { ReviewDocument, ReviewStatus } from "../schema";
import { useReviewContext } from "./review-context";

type Decision = "under_review" | "needs_changes" | "approved" | "rejected";
const ORDER: Decision[] = ["under_review", "needs_changes", "approved", "rejected"];

/**
 * Decision panel (spec §9.2). Offers only the decisions the database would accept
 * (allowed_decisions). The database checks permission, transition, reason and items again.
 */
export function DecisionPanel({
  applicationId,
  allowed,
  documents,
}: {
  applicationId: string;
  allowed: ReviewStatus[];
  documents: ReviewDocument[];
}) {
  const t = useTranslations("review.decision");
  const tLabel = useTranslations("review");
  const tErr = useTranslations("review.errors");
  const router = useRouter();
  const id = useId();
  const { pretickedDocument } = useReviewContext();
  const [reason, setReason] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const entries = useMemo(() => checklistEntries(documents), [documents]);
  const decisions = ORDER.filter((d) => allowed.includes(d));
  const canAskChanges = decisions.includes("needs_changes");
  const needsReasonField = canAskChanges || decisions.includes("rejected");

  // A file-type mismatch pre-ticks that document (derived, so no effect): ticked unless the reviewer
  // unticked it, with a ready-made note until they write their own.
  const pretickKey =
    pretickedDocument &&
    canAskChanges &&
    entries.some((entry) => entryKey(entry) === `document:${pretickedDocument}`)
      ? `document:${pretickedDocument}`
      : null;
  const effectiveTicked = useMemo(() => {
    const next = new Set(ticked);
    if (pretickKey && !dismissed.has(pretickKey)) next.add(pretickKey);
    return next;
  }, [ticked, dismissed, pretickKey]);
  const noteFor = (key: string) => itemNotes[key] ?? (key === pretickKey ? t("pretickNote") : "");
  const effectiveNotes = Object.fromEntries(
    entries.map((entry) => [entryKey(entry), noteFor(entryKey(entry))]),
  );

  if (decisions.length === 0) return null;

  const entryLabel = (entry: ChecklistEntry) =>
    entry.kind === "section"
      ? t(`sectionLabels.${entry.key}`)
      : tLabel.has(`docTypes.${entry.docType}` as never)
        ? tLabel(`docTypes.${entry.docType}` as never)
        : entry.docType;

  const validate = (decision: Decision): string | null => {
    if (reason.trim().length > LIMITS.reason) return t("invalidReason");
    if (internalNote.trim().length > LIMITS.internalNote) return t("invalidInternal");
    if ((decision === "needs_changes" || decision === "rejected") && !reason.trim())
      return tErr("reason_required");
    if (decision === "needs_changes") {
      const items = toReviewItems(entries, effectiveNotes, effectiveTicked);
      if (!items) return t("invalidItems");
      if (items.length === 0) return tErr("items_required");
    }
    return null;
  };

  const confirm = (decision: Decision, close: () => void) => {
    const problem = validate(decision);
    if (problem) {
      setError(problem);
      return;
    }
    start(async () => {
      setError(null);
      const result = await decide({
        applicationId,
        decision,
        reason: decision === "needs_changes" || decision === "rejected" ? reason : "",
        items:
          decision === "needs_changes"
            ? (toReviewItems(entries, effectiveNotes, effectiveTicked) ?? [])
            : [],
        internalNote,
      });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      close();
      setMessage(t(`done.${result.status}`));
      setReason("");
      setInternalNote("");
      setTicked(new Set());
      setDismissed(pretickKey ? new Set([pretickKey]) : new Set());
      setItemNotes({});
      router.refresh();
    });
  };

  const buttonLabel: Record<Decision, string> = {
    under_review: t("start"),
    needs_changes: t("needsChanges"),
    approved: t("approve"),
    rejected: t("reject"),
  };

  return (
    <section aria-labelledby={`${id}-title`} className={cn(card, "p-5 sm:p-6")}>
      <h2 id={`${id}-title`} className="text-lg font-bold">
        {t("title")}
      </h2>
      {message && (
        <p
          role="status"
          className="mt-3 rounded-lg bg-tint-green p-3 text-sm font-semibold text-green-ink"
        >
          {message}
        </p>
      )}

      {canAskChanges && (
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold text-ink">{t("checklistTitle")}</legend>
          <p className="text-sm text-body">{t("checklistHint")}</p>
          <ul className="mt-3 space-y-2">
            {entries.map((entry) => {
              const key = entryKey(entry);
              const checked = effectiveTicked.has(key);
              const label = entryLabel(entry);
              return (
                <li
                  key={key}
                  className={cn(
                    "rounded-xl border border-line p-3",
                    checked && "border-brand-blue bg-tint-blue-soft",
                  )}
                >
                  <label className="flex cursor-pointer items-center gap-3 font-semibold text-ink">
                    <input
                      type="checkbox"
                      className="size-5 accent-brand-blue"
                      checked={checked}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setTicked((current) => {
                          const next = new Set(current);
                          if (on) next.add(key);
                          else next.delete(key);
                          return next;
                        });
                        setDismissed((current) => {
                          const next = new Set(current);
                          if (on) next.delete(key);
                          else next.add(key);
                          return next;
                        });
                      }}
                    />
                    {label}
                  </label>
                  {checked && (
                    <div className="mt-2">
                      <label htmlFor={`${id}-${key}`} className="sr-only">
                        {t("itemNoteLabel", { item: label })}
                      </label>
                      <textarea
                        id={`${id}-${key}`}
                        rows={2}
                        maxLength={LIMITS.itemNote}
                        value={noteFor(key)}
                        onChange={(e) =>
                          setItemNotes((current) => ({ ...current, [key]: e.target.value }))
                        }
                        className="w-full rounded-lg border border-input bg-panel p-2 text-sm focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none"
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      {needsReasonField && (
        <div className="mt-4">
          <label htmlFor={`${id}-reason`} className="block text-sm font-semibold text-ink">
            {t("reasonLabel")}
          </label>
          <textarea
            id={`${id}-reason`}
            rows={3}
            maxLength={LIMITS.reason}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby={`${id}-reason-hint`}
            className="mt-1.5 w-full rounded-lg border border-input bg-panel p-2 focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none"
          />
          <p id={`${id}-reason-hint`} className="mt-1 text-sm text-body">
            {t("reasonHint")}
          </p>
        </div>
      )}

      <div className="mt-4">
        <label htmlFor={`${id}-internal`} className="block text-sm font-semibold text-ink">
          {t("internalLabel")}
        </label>
        <textarea
          id={`${id}-internal`}
          rows={2}
          maxLength={LIMITS.internalNote}
          value={internalNote}
          onChange={(e) => setInternalNote(e.target.value)}
          aria-describedby={`${id}-internal-hint`}
          className="mt-1.5 w-full rounded-lg border border-input bg-panel p-2 focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none"
        />
        <p id={`${id}-internal-hint`} className="mt-1 text-sm text-body">
          {t("internalHint")}
        </p>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-error p-3 text-sm text-error">
          {error}
        </p>
      )}

      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        {decisions.map((decision) => (
          <ConfirmDialog
            key={decision}
            trigger={
              <Button
                type="button"
                variant={decision === "approved" ? "primary" : "outline"}
                className={cn("min-h-11 w-full", decision === "rejected" && "text-error")}
              >
                {buttonLabel[decision]}
              </Button>
            }
            title={t(`confirmTitle.${decision}`)}
            body={t(`confirmBody.${decision}`)}
            confirmLabel={buttonLabel[decision]}
            pending={pending}
            error={error}
            onConfirm={(_reason, close) => confirm(decision, close)}
          />
        ))}
      </div>
    </section>
  );
}

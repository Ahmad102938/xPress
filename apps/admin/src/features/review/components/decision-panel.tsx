"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleSlash, Eye, PenLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card } from "@/lib/ui";
import { decide } from "../actions";
import { checklistEntries, entryKey, toReviewItems, type ChecklistEntry } from "../checklist";
import { LIMITS } from "../errors";
import type { ReviewDocument, ReviewStatus } from "../schema";
import { useReviewContext } from "./review-context";

type Decision = "under_review" | "needs_changes" | "approved" | "rejected";
const ORDER: Decision[] = ["under_review", "approved", "needs_changes", "rejected"];
const ICONS: Record<Decision, typeof Eye> = {
  under_review: Eye,
  approved: CircleCheck,
  needs_changes: PenLine,
  rejected: CircleSlash,
};
const TONES: Record<Decision, string> = {
  under_review:
    "aria-pressed:border-brand-blue aria-pressed:bg-tint-blue aria-pressed:text-deep-blue",
  approved: "aria-pressed:border-green-ink aria-pressed:bg-tint-green aria-pressed:text-green-ink",
  needs_changes: "aria-pressed:border-warning aria-pressed:bg-tint-cream aria-pressed:text-warning",
  rejected: "aria-pressed:border-error aria-pressed:bg-[#fdecec] aria-pressed:text-[#a1121a]",
};

const textarea =
  "mt-1.5 w-full rounded-lg border border-input bg-panel p-2.5 text-sm focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none";

/**
 * Decision panel (spec §9.2). Step 1: pick one of the decisions the database would accept
 * (allowed_decisions). Step 2: only the fields that decision needs. Step 3: confirm in a dialog.
 * A file-type mismatch selects "Ask for changes" with that document ticked.
 */
export function DecisionPanel({
  applicationId,
  allowed,
  documents,
  approvalBlockedBy = [],
}: {
  applicationId: string;
  allowed: ReviewStatus[];
  documents: ReviewDocument[];
  /** P3 §3.3: doc types still unverified while the approval gate is on (from the database). */
  approvalBlockedBy?: string[];
}) {
  const t = useTranslations("review.decision");
  const tLabel = useTranslations("review");
  const tErr = useTranslations("review.errors");
  const router = useRouter();
  const id = useId();
  const { pretickedDocument } = useReviewContext();
  const [chosen, setChosen] = useState<Decision | null>(null);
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

  // A file-type mismatch pre-ticks that document and, until the reviewer picks something else,
  // selects "Ask for changes" (derived, no effect).
  const pretickKey =
    pretickedDocument &&
    canAskChanges &&
    entries.some((entry) => entryKey(entry) === `document:${pretickedDocument}`)
      ? `document:${pretickedDocument}`
      : null;
  const mode: Decision | null =
    chosen ?? (pretickKey && !dismissed.has(pretickKey) ? "needs_changes" : null);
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

  const label: Record<Decision, string> = {
    under_review: t("start"),
    needs_changes: t("needsChanges"),
    approved: t("approve"),
    rejected: t("reject"),
  };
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
      setChosen(null);
      setReason("");
      setInternalNote("");
      setTicked(new Set());
      setDismissed(pretickKey ? new Set([pretickKey]) : new Set());
      setItemNotes({});
      router.refresh();
    });
  };

  const choose = (decision: Decision) => {
    setError(null);
    setMessage(null);
    if (decision !== "needs_changes" && pretickKey)
      setDismissed((current) => new Set(current).add(pretickKey));
    setChosen(decision);
  };

  const toggle = (key: string, on: boolean) => {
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
  };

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

      <div role="group" aria-label={t("title")} className="mt-3 grid grid-cols-2 gap-2 md:mt-4">
        {decisions.map((decision) => {
          const Icon = ICONS[decision];
          return (
            <button
              key={decision}
              type="button"
              aria-pressed={mode === decision}
              onClick={() => choose(decision)}
              className={cn(
                "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-ink hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                TONES[decision],
              )}
            >
              <Icon aria-hidden="true" className="size-4" />
              {label[decision]}
            </button>
          );
        })}
      </div>

      {mode && (
        <div className="mt-3.5 border-t border-line pt-3.5 md:mt-5 md:pt-5">
          <p className="text-sm text-body">{t(`confirmBody.${mode}`)}</p>

          {mode === "needs_changes" && (
            <fieldset className="mt-3 md:mt-4">
              <legend className="text-sm font-semibold text-ink">{t("checklistTitle")}</legend>
              <p className="text-xs text-body">{t("checklistHint")}</p>
              <ul className="mt-2 space-y-1.5">
                {entries.map((entry) => {
                  const key = entryKey(entry);
                  const checked = effectiveTicked.has(key);
                  const itemLabel = entryLabel(entry);
                  return (
                    <li
                      key={key}
                      className={cn(
                        "rounded-lg border border-line px-3 py-2",
                        checked && "border-brand-blue bg-tint-blue-soft",
                      )}
                    >
                      <label className="flex min-h-8 cursor-pointer items-center gap-3 text-sm font-semibold text-ink">
                        <input
                          type="checkbox"
                          className="size-4 accent-brand-blue"
                          checked={checked}
                          onChange={(e) => toggle(key, e.target.checked)}
                        />
                        {itemLabel}
                      </label>
                      {checked && (
                        <>
                          <label htmlFor={`${id}-${key}`} className="sr-only">
                            {t("itemNoteLabel", { item: itemLabel })}
                          </label>
                          <textarea
                            id={`${id}-${key}`}
                            rows={2}
                            maxLength={LIMITS.itemNote}
                            value={noteFor(key)}
                            onChange={(e) =>
                              setItemNotes((current) => ({ ...current, [key]: e.target.value }))
                            }
                            className={textarea}
                          />
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}

          {(mode === "needs_changes" || mode === "rejected") && (
            <div className="mt-3 md:mt-4">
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
                className={textarea}
              />
              <p id={`${id}-reason-hint`} className="mt-1 text-xs text-body">
                {t("reasonHint")}
              </p>
            </div>
          )}

          <div className="mt-3 md:mt-4">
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
              className={textarea}
            />
            <p id={`${id}-internal-hint`} className="mt-1 text-xs text-body">
              {t("internalHint")}
            </p>
          </div>

          {error && <InlineAlert className="mt-3 md:mt-4">{error}</InlineAlert>}

          {mode === "approved" && approvalBlockedBy.length > 0 ? (
            <div role="note" className="mt-3 rounded-xl bg-tint-cream p-4 text-sm text-ink md:mt-4">
              <p className="font-semibold">{t("verifyFirst")}</p>
              <ul className="mt-1 list-disc pl-5 text-body">
                {approvalBlockedBy.map((docType) => (
                  <li key={docType}>
                    {tLabel.has(`docTypes.${docType}` as never)
                      ? tLabel(`docTypes.${docType}` as never)
                      : docType}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ConfirmDialog
              trigger={
                <Button
                  type="button"
                  variant={mode === "rejected" ? "outline" : "primary"}
                  className={cn(
                    "mt-3 min-h-11 w-full md:mt-4",
                    mode === "rejected" && "border-error text-error",
                  )}
                >
                  {t("continue", { action: label[mode] })}
                </Button>
              }
              title={t(`confirmTitle.${mode}`)}
              body={t(`confirmBody.${mode}`)}
              confirmLabel={label[mode]}
              pending={pending}
              error={error}
              onConfirm={(_reason, close) => confirm(mode, close)}
            />
          )}
        </div>
      )}
    </section>
  );
}

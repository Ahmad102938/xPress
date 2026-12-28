"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Clock, Download, FileText, ShieldOff, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { parseIncompleteKey } from "@acurexpress/core";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { openDocument, rejectDocuments, verifyDocument } from "../actions";
import type { DocumentChecks } from "../data";
import { LIMITS } from "../errors";
import type { ReviewDocument } from "../schema";
import { useReviewContext } from "./review-context";

/**
 * Documents (spec §9.2, D25): download only, each open audited and type-checked on the server.
 * A type mismatch pre-ticks the document in the decision checklist when it can be a review item.
 *
 * P3 (docs/specs/partner-p3-document-verification.md §6): each document shows whether HCQ verified
 * it. While the application is with HCQ (`canVerify`), staff verify documents one by one, or tick
 * several to reject, each with a note for the partner, and send them back in one step. The database
 * decides every rule; this only collects the input.
 */
export function DocumentsCard({
  applicationId,
  documents,
  missing,
  canDecide,
  checks = null,
  canVerify = false,
  canReject = canVerify,
}: {
  applicationId?: string;
  documents: ReviewDocument[];
  missing: string[];
  canDecide: boolean;
  checks?: DocumentChecks | null;
  canVerify?: boolean;
  /** L1.1 §16.3: false for approved partners (verify only). */
  canReject?: boolean;
}) {
  const t = useTranslations("review");
  const tv = useTranslations("review.verify");
  const id = useId();
  const router = useRouter();
  const { pretickDocument } = useReviewContext();
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<Record<string, string>>({});
  const [batchError, setBatchError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sending, startSend] = useTransition();
  const [, start] = useTransition();
  const verifying = canVerify && checks !== null && applicationId !== undefined;
  const rejectIds = Object.keys(rejecting);

  const verify = (doc: ReviewDocument) =>
    start(async () => {
      setBusy(`verify:${doc.id}`);
      setMessage(null);
      setErrors((current) => ({ ...current, [doc.id]: "" }));
      const result = await verifyDocument({ documentId: doc.id });
      setBusy(null);
      if (!result.ok) {
        setErrors((current) => ({ ...current, [doc.id]: t(`errors.${result.error}`) }));
        return;
      }
      setMessage(tv("verifiedOne", { label: label(doc.doc_type) }));
      router.refresh();
    });

  const toggleReject = (docId: string, on: boolean) =>
    setRejecting((current) => {
      const next = { ...current };
      if (on) next[docId] = next[docId] ?? "";
      else delete next[docId];
      return next;
    });

  const sendBack = (close: () => void) => {
    const items = rejectIds.map((documentId) => ({
      documentId,
      note: rejecting[documentId] ?? "",
    }));
    if (items.some((item) => item.note.trim().length < 1)) {
      setBatchError(tv("noteRequired"));
      return;
    }
    if (!applicationId) return;
    startSend(async () => {
      setBatchError(null);
      const result = await rejectDocuments({ applicationId, items });
      if (!result.ok) {
        setBatchError(t(`errors.${result.error}`));
        return;
      }
      close();
      setRejecting({});
      setMessage(tv("sentBack", { count: items.length }));
      router.refresh();
    });
  };
  const label = (docType: string) =>
    t.has(`docTypes.${docType}` as never) ? t(`docTypes.${docType}` as never) : docType;

  const download = (doc: ReviewDocument) =>
    start(async () => {
      setBusy(doc.id);
      setErrors((current) => ({ ...current, [doc.id]: "" }));
      const result = await openDocument({ documentId: doc.id });
      setBusy(null);
      if (result.ok) {
        window.location.assign(result.url);
        return;
      }
      setErrors((current) => ({ ...current, [doc.id]: t(`errors.${result.error}`) }));
      if (result.error === "type_mismatch" && canDecide && doc.review_state === "uploaded")
        pretickDocument(doc.id);
    });

  const missingItems = missing
    .map((key) => parseIncompleteKey(key))
    .flatMap((item) => {
      if (item.kind === "document")
        return [t("detail.missing.document", { label: label(item.docType) })];
      if (item.kind === "replace")
        return [t("detail.missing.replace", { label: label(item.docType) })];
      if (item.kind === "pending_uploads") return [t("detail.missing.pendingUploads")];
      return [];
    });

  return (
    <section aria-labelledby="documents-title" className={cn(card, "p-4 sm:p-6")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="documents-title" className="text-lg font-bold">
          {t("detail.documents")}
        </h2>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint-cream px-2.5 py-0.5 text-xs font-semibold text-warning">
          <ShieldOff aria-hidden="true" className="size-3.5" />
          {t("detail.notScanned")}
        </span>
      </div>
      {documents.length === 0 ? (
        <p className="mt-3 text-body">{t("detail.noDocuments")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line md:mt-4">
          {documents.map((doc) => {
            const state = checks?.byId[doc.id];
            const verified = state?.verified === true;
            const actionable = verifying && doc.review_state === "uploaded";
            const rejectOn = doc.id in rejecting;
            return (
              <li key={doc.id} className="flex flex-wrap items-center gap-3 py-3">
                <span
                  aria-hidden="true"
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                >
                  <FileText className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{label(doc.doc_type)}</p>
                  <p className="text-sm text-body">
                    {t(`detail.docState.${doc.review_state}`)}
                    {doc.size_bytes
                      ? ` · ${t("detail.size", { kb: Math.max(1, Math.round(doc.size_bytes / 1024)) })}`
                      : ""}
                    {doc.uploaded_at ? ` · ${formatDateTime(doc.uploaded_at)}` : ""}
                  </p>
                  {checks && doc.review_state === "uploaded" && (
                    <p
                      className={cn(
                        "mt-1 inline-flex items-center gap-1.5 text-sm font-semibold",
                        verified ? "text-green-ink" : "text-warning",
                      )}
                    >
                      {verified ? (
                        <CircleCheck aria-hidden="true" className="size-4" />
                      ) : (
                        <Clock aria-hidden="true" className="size-4" />
                      )}
                      {verified ? tv("verified") : tv("notVerified")}
                    </p>
                  )}
                  {checks && doc.review_state === "needs_replacement" && (
                    <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-error">
                      <TriangleAlert aria-hidden="true" className="size-4" />
                      {tv("rejected")}
                    </p>
                  )}
                  {errors[doc.id] && <InlineAlert className="mt-1">{errors[doc.id]}</InlineAlert>}
                </div>
                {actionable && !verified && (
                  <Button
                    type="button"
                    className="min-h-11 gap-2"
                    disabled={busy !== null || sending}
                    aria-busy={busy === `verify:${doc.id}`}
                    aria-label={`${tv("verify")}: ${label(doc.doc_type)}`}
                    onClick={() => verify(doc)}
                  >
                    <CircleCheck aria-hidden="true" className="size-4" />
                    {busy === `verify:${doc.id}` ? tv("verifying") : tv("verify")}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 gap-2"
                  disabled={busy !== null}
                  aria-busy={busy === doc.id}
                  aria-label={`${t("detail.download")}: ${label(doc.doc_type)}`}
                  onClick={() => download(doc)}
                >
                  <Download aria-hidden="true" className="size-4" />
                  {busy === doc.id ? t("detail.downloading") : t("detail.download")}
                </Button>
                {actionable && canReject && (
                  <div className="w-full">
                    <Button
                      type="button"
                      variant="outline"
                      aria-pressed={rejectOn}
                      className={cn(
                        "min-h-11 gap-2",
                        rejectOn && "border-error bg-panel text-error",
                      )}
                      disabled={sending}
                      onClick={() => toggleReject(doc.id, !rejectOn)}
                    >
                      <TriangleAlert aria-hidden="true" className="size-4" />
                      {tv("rejectThis", { label: label(doc.doc_type) })}
                    </Button>
                    {rejectOn && (
                      <>
                        <label htmlFor={`${id}-${doc.id}`} className="block text-sm text-body">
                          {tv("noteLabel")}
                        </label>
                        <textarea
                          id={`${id}-${doc.id}`}
                          rows={2}
                          maxLength={LIMITS.itemNote}
                          value={rejecting[doc.id] ?? ""}
                          onChange={(e) =>
                            setRejecting((current) => ({ ...current, [doc.id]: e.target.value }))
                          }
                          className="mt-1 w-full rounded-lg border border-input bg-panel p-2.5 text-sm focus-visible:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue/30 focus-visible:outline-none"
                        />
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {message && (
        <p
          role="status"
          className="mt-3 rounded-lg bg-tint-green p-3 text-sm font-semibold text-green-ink"
        >
          {message}
        </p>
      )}
      {verifying && canReject && rejectIds.length > 0 && (
        <div className="mt-3 border-t border-line pt-3 md:mt-4 md:pt-4">
          <p className="text-sm text-body">{tv("sendBackHint")}</p>
          {batchError && <InlineAlert className="mt-2">{batchError}</InlineAlert>}
          <ConfirmDialog
            trigger={
              <Button
                type="button"
                variant="outline"
                className="mt-3 min-h-11 w-full border-error text-error"
              >
                {tv("sendBack", { count: rejectIds.length })}
              </Button>
            }
            title={tv("confirmTitle")}
            body={tv("confirmBody", { count: rejectIds.length })}
            confirmLabel={tv("sendBack", { count: rejectIds.length })}
            pending={sending}
            error={batchError}
            onConfirm={(_reason, close) => sendBack(close)}
          />
        </div>
      )}
      {missingItems.length > 0 && (
        <div className="mt-3 rounded-xl bg-tint-blue-soft p-4 md:mt-4">
          <p className="text-sm font-semibold text-ink">{t("detail.missingTitle")}</p>
          <ul className="mt-1 list-disc pl-5 text-sm text-body">
            {missingItems.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

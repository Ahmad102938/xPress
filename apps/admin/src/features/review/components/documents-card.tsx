"use client";

import { useState, useTransition } from "react";
import { Download, FileText, ShieldOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { parseIncompleteKey } from "@acurexpress/core";
import { Button, cn } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { openDocument } from "../actions";
import type { ReviewDocument } from "../schema";
import { useReviewContext } from "./review-context";

/**
 * Documents (spec §9.2, D25): download only, each open audited and type-checked on the server.
 * A type mismatch pre-ticks the document in the decision checklist when it can be a review item.
 */
export function DocumentsCard({
  documents,
  missing,
  canDecide,
}: {
  documents: ReviewDocument[];
  missing: string[];
  canDecide: boolean;
}) {
  const t = useTranslations("review");
  const { pretickDocument } = useReviewContext();
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [, start] = useTransition();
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
    <section aria-labelledby="documents-title" className={cn(card, "p-5 sm:p-6")}>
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
        <ul className="mt-4 divide-y divide-line">
          {documents.map((doc) => (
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
                {errors[doc.id] && (
                  <p role="alert" className="mt-1 text-sm text-error">
                    {errors[doc.id]}
                  </p>
                )}
              </div>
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
            </li>
          ))}
        </ul>
      )}
      {missingItems.length > 0 && (
        <div className="mt-4 rounded-xl bg-tint-blue-soft p-4">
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

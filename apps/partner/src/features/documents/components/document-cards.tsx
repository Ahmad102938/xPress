"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { PARTNER_DOC_TYPES, type PartnerDocTypeKey } from "@acurexpress/core";
import { Button, InlineAlert } from "@acurexpress/ui";
import { createClient } from "@acurexpress/db/client";
import { discardDocument, finalizeUpload, previewDocument, startUpload } from "../actions";
import { prepareFile } from "../prepare-file";

export interface DocumentRow {
  id: string;
  doc_type: string;
  review_state: "pending_check" | "uploaded" | "needs_replacement";
  uploaded_at: string | null;
  /** P3: when HCQ verified this file (null until checked). */
  verified_at?: string | null;
}

/**
 * One card per doc type (docs/specs/partner-t5-screens.md §8): choose or drag a file (camera on
 * mobile), prepared in the browser, uploaded straight to Storage with a signed link, then
 * finalised. Replace and remove while editable. Errors are text, not colour alone.
 */
export function DocumentCards({
  applicationId,
  docTypes,
  required,
  documents,
  notes,
  disabled,
  totalUsed,
  totalMax,
}: {
  applicationId: string;
  docTypes: PartnerDocTypeKey[];
  required: PartnerDocTypeKey[];
  documents: DocumentRow[];
  notes: Record<string, string>;
  disabled: boolean;
  totalUsed: number;
  totalMax: number;
}) {
  const t = useTranslations("documents");
  const [rows, setRows] = useState(documents);
  const [used, setUsed] = useState(totalUsed);
  return (
    <div>
      <p className="text-sm text-body" aria-live="polite">
        {t("remaining", { used, max: totalMax })}
      </p>
      <ul className="mt-3 grid gap-4 md:mt-4 md:grid-cols-2">
        {docTypes.map((docType) => (
          <li key={docType}>
            <Card
              applicationId={applicationId}
              docType={docType}
              isRequired={required.includes(docType)}
              rows={rows.filter((row) => row.doc_type === docType)}
              notes={notes}
              disabled={disabled}
              onChange={(next) =>
                setRows((all) => [...all.filter((row) => row.doc_type !== docType), ...next])
              }
              onStarted={() => setUsed((n) => n + 1)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Card({
  applicationId,
  docType,
  isRequired,
  rows,
  notes,
  disabled,
  onChange,
  onStarted,
}: {
  applicationId: string;
  docType: PartnerDocTypeKey;
  isRequired: boolean;
  rows: DocumentRow[];
  notes: Record<string, string>;
  disabled: boolean;
  onChange: (rows: DocumentRow[]) => void;
  onStarted: () => void;
}) {
  const t = useTranslations("documents");
  const tTypes = useTranslations("documents.types");
  const tErrors = useTranslations("errors");
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mimes = PARTNER_DOC_TYPES[docType].mimes;
  const photoOnly = !mimes.includes("application/pdf");
  const current = rows.find((row) => row.review_state === "uploaded");
  const flagged = rows.find((row) => row.review_state === "needs_replacement");

  const errorText = (key: string) => {
    const k = key as Parameters<typeof tErrors>[0];
    return tErrors.has(k) ? tErrors(k) : tErrors("unavailable");
  };

  async function upload(file: File) {
    setError(null);
    setBusy(true);
    try {
      const prepared = await prepareFile(file, mimes, docType === "logo" ? "display" : "evidence");
      if (!prepared.ok) return setError(t(prepared.reason));
      const started = await startUpload({
        applicationId,
        docType,
        mime: prepared.mime,
        size: prepared.size,
      });
      if (!started.ok) return setError(errorText(started.error));
      onStarted();
      const { error: uploadError } = await createClient()
        .storage.from("partner-documents")
        .uploadToSignedUrl(started.path, started.token, prepared.file, {
          contentType: prepared.mime,
          upsert: false,
        });
      if (uploadError) return setError(errorText("upload_missing"));
      const finished = await finalizeUpload({ documentId: started.documentId });
      if (!finished.ok) return setError(errorText(finished.error));
      // The new upload replaces any flagged one of this type (done by the database).
      onChange([
        ...rows.filter((row) => row.review_state !== "needs_replacement" && row.id !== current?.id),
        ...(current ? [current] : []),
        {
          id: started.documentId,
          doc_type: docType,
          review_state: "uploaded",
          uploaded_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
      if (camera.current) camera.current.value = "";
    }
  }

  async function remove(row: DocumentRow) {
    setBusy(true);
    const result = await discardDocument({ documentId: row.id });
    setBusy(false);
    if (!result.ok) return setError(errorText(result.error));
    onChange(rows.filter((r) => r.id !== row.id));
  }

  async function view(row: DocumentRow) {
    const result = await previewDocument({ documentId: row.id });
    if (result.ok) window.open(result.url, "_blank", "noopener");
    else setError(errorText(result.error));
  }

  return (
    <div
      className={`panel flex h-full flex-col p-4 ${flagged ? "border-2 border-warning" : ""}`}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files[0];
        if (file && !disabled && !busy) void upload(file);
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-bold text-ink">{tTypes(docType)}</h3>
        <span className="text-xs font-semibold text-muted">
          {isRequired ? t("required") : t("optional")}
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">{photoOnly ? t("photoHint") : t("fileHint")}</p>
      {flagged && (
        <p className="mt-2 text-sm font-semibold text-ink">
          {t("flagged")}
          {notes[flagged.id] ? `: ${notes[flagged.id]}` : ""}
        </p>
      )}
      {current && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-green-ink">✓ {t("uploaded")}</span>
          {current.verified_at && (
            <span className="font-semibold text-green-ink">· {t("verified")}</span>
          )}
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => void view(current)}
          >
            {t("preview")}
          </Button>
          {!disabled && (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              disabled={busy}
              onClick={() => void remove(current)}
            >
              {t("remove")}
            </Button>
          )}
        </div>
      )}
      {!disabled && (
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
          <input
            ref={input}
            type="file"
            accept={mimes.join(",")}
            className="sr-only"
            id={`file-${docType}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <label
            htmlFor={`file-${docType}`}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue"
          >
            {busy ? t("uploading") : current || flagged ? t("replace") : t("choose")}
          </label>
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            id={`camera-${docType}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <label
            htmlFor={`camera-${docType}`}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-brand-blue px-4 font-semibold text-brand-blue md:hidden"
          >
            {t("camera")}
          </label>
          <span className="hidden text-sm text-muted md:inline">{t("dragHint")}</span>
        </div>
      )}
      {error && <InlineAlert className="mt-2">{error}</InlineAlert>}
    </div>
  );
}

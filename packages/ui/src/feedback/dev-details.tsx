"use client";

import { useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * Technical details for developers and testers: error code, request id, digest, message. Shown only
 * when the app says so (non-production); real users never see it. Never put secrets, personal or
 * health data in these fields: they are copied to the clipboard as plain text.
 */
export interface DevDetails {
  code?: string | null;
  requestId?: string | null;
  digest?: string | null;
  message?: string | null;
}

export function hasDetails(d: DevDetails | null | undefined): d is DevDetails {
  return !!d && Object.values(d).some((v) => typeof v === "string" && v.length > 0);
}

export function DevDetailsPanel({ details }: { details: DevDetails }) {
  const t = useTranslations("feedback");
  const [copied, setCopied] = useState(false);
  const rows = (
    [
      ["code", details.code],
      ["requestId", details.requestId],
      ["digest", details.digest],
      ["message", details.message],
    ] as const
  ).filter(([, v]) => !!v);
  const text = rows.map(([k, v]) => `${k}: ${v}`).join("\n");
  return (
    <details className="group mt-3 rounded-lg border border-dashed border-[#cbd5e1] bg-[#f8fafc] text-left text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 font-semibold text-body focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <ChevronDown
          aria-hidden="true"
          className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
        {t("details")}
        <span className="ml-auto rounded bg-[#e2e8f0] px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-body uppercase">
          {t("devOnly")}
        </span>
      </summary>
      <dl className="grid gap-1 px-3 pb-2 font-mono text-xs text-ink">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-2 break-all">
            <dt className="shrink-0 text-body">{t(`fields.${k}`)}:</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => setCopied(true));
          }}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 text-xs font-semibold text-ink hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          {copied ? (
            <Check aria-hidden="true" className="size-3.5" />
          ) : (
            <Copy aria-hidden="true" className="size-3.5" />
          )}
          {copied ? t("copied") : t("copy")}
        </button>
      </div>
    </details>
  );
}

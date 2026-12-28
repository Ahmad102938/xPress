"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";

/** PA1 §5.3: the clinic's approved logo (same-origin route), or its initials when there is none or it fails. */
export function ClinicLogo({
  reference,
  logo,
  name,
  small = false,
  large = false,
}: {
  reference: string;
  logo: string | null;
  name: string;
  /** A 24 px tile for one-line rows (the list); 48 px otherwise. */
  small?: boolean;
  /** UI-P1: a 72 px tile beside a page title. */
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (logo && !failed)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
      <img
        // It can fail before React is listening (the page comes from the server): look once it is.
        ref={(el) => {
          if (el?.complete && el.naturalWidth === 0) setFailed(true);
        }}
        src={`/api/directory/logo/${reference}?v=${logo}`}
        alt=""
        width={small ? 24 : large ? 72 : 48}
        height={small ? 24 : large ? 72 : 48}
        onError={() => setFailed(true)}
        className={
          small
            ? "size-6 shrink-0 rounded-md border border-line bg-panel object-contain"
            : large
              ? "size-12 shrink-0 rounded-xl border border-line bg-panel object-contain md:size-18 md:rounded-2xl"
              : "size-12 shrink-0 rounded-xl border border-line bg-panel object-contain"
        }
      />
    );
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";
  return (
    <span
      aria-hidden="true"
      className={
        small
          ? "flex size-6 shrink-0 items-center justify-center rounded-md bg-tint-green text-[10px] font-bold text-green-ink"
          : large
            ? "flex size-12 shrink-0 items-center justify-center rounded-xl bg-tint-green text-base font-bold text-green-ink md:size-18 md:rounded-2xl md:text-xl"
            : "flex size-12 shrink-0 items-center justify-center rounded-xl bg-tint-green text-sm font-bold text-green-ink"
      }
    >
      {initials}
    </span>
  );
}

/** PA1 §5.3: copy the booking reference; the result is announced. */
export function CopyReference({ reference }: { reference: string }) {
  const t = useTranslations("appointments.detail");
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(reference).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-body hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
    >
      <span className="font-mono tracking-wide text-ink">{reference}</span>
      {copied ? (
        <Check aria-hidden="true" className="size-4 text-green-ink" />
      ) : (
        <Copy aria-hidden="true" className="size-4" />
      )}
      <span className="sr-only">{t("copy")}</span>
      <span aria-live="polite" className="sr-only">
        {copied ? t("copied") : ""}
      </span>
    </button>
  );
}

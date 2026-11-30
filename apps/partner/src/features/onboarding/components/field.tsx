"use client";

import { useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";

/**
 * A labelled field: visible label, red asterisk plus hidden "required" text, hint, and an error
 * message tied with aria-describedby. Never relies on colour alone (text + border).
 */
export function Field({
  label,
  required = false,
  hint,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  children: (props: { id: string; describedBy: string; invalid: boolean }) => ReactNode;
}) {
  const t = useTranslations("onboarding.page");
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
        {required && (
          <>
            <span aria-hidden="true" className="ml-0.5 text-error">
              *
            </span>
            <span className="sr-only"> ({t("required")})</span>
          </>
        )}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}

export const inputClass =
  "h-12 w-full rounded-md border border-input bg-panel px-3 text-base text-ink placeholder:text-muted aria-[invalid=true]:border-error";

/** One section row: title and help on the left, fields on the right (stacked on mobile). */
export function SectionRow({
  title,
  help,
  highlight,
  children,
  onLeave,
}: {
  title: string;
  help: string;
  highlight?: string | null;
  children: ReactNode;
  onLeave?: () => void;
}) {
  return (
    <section
      className={`grid gap-4 border-b border-line py-6 last:border-b-0 md:grid-cols-[1fr_2fr] ${
        highlight ? "rounded-md border-l-4 border-l-warning bg-warning-bg px-3" : ""
      }`}
      onBlur={(event) => {
        // Leaving the section (focus moved outside it) triggers its autosave.
        if (onLeave && !event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
      }}
    >
      <div>
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        <p className="mt-1 text-sm text-body">{help}</p>
        {highlight && <p className="mt-2 text-sm font-semibold text-ink">{highlight}</p>}
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

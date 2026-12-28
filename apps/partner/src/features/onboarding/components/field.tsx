"use client";

import { useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { FieldError, invalidFieldClass } from "@acurexpress/ui";

/**
 * A labelled field: visible label, red asterisk plus hidden "required" text, hint, and an error
 * message tied with aria-describedby. Never relies on colour alone (text + border).
 */
export function Field({
  label,
  required = false,
  hint,
  error,
  fieldId,
  children,
}: {
  /** Stable DOM id (e.g. partnerFieldId(...)) so the review page can link straight to the field. */
  fieldId?: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  children: (props: { id: string; describedBy: string; invalid: boolean }) => ReactNode;
}) {
  const t = useTranslations("onboarding.page");
  const autoId = useId();
  const id = fieldId ?? autoId;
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
        <p id={`${id}-hint`} className="text-sm text-body">
          {hint}
        </p>
      )}
      <div role="alert">
        {error && (
          <FieldError id={`${id}-error`} className="mt-0">
            {error}
          </FieldError>
        )}
      </div>
    </div>
  );
}

export const inputClass = `h-12 w-full rounded-xl border border-input bg-panel px-3.5 text-base text-ink shadow-[inset_0_1px_2px_rgb(15_27_51/0.04)] placeholder:text-muted scroll-mt-28 focus-visible:border-brand-blue focus-visible:ring-4 focus-visible:ring-brand-blue/15 focus-visible:outline-none disabled:bg-page ${invalidFieldClass}`;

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
      className={`grid gap-5 border-b border-line py-5 last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-8 md:py-7 ${
        highlight
          ? "-mx-4 rounded-2xl border-l-4 border-l-warning bg-warning-bg px-4 md:-mx-6 md:px-6"
          : ""
      }`}
      onBlur={(event) => {
        // Leaving the section (focus moved outside it) triggers its autosave.
        if (onLeave && !event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
      }}
    >
      <div>
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-body">{help}</p>
        {highlight && <p className="mt-2 text-sm font-semibold text-ink">{highlight}</p>}
      </div>
      <div className="flex flex-col gap-3 md:gap-4">{children}</div>
    </section>
  );
}

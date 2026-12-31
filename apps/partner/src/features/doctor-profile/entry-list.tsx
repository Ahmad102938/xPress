"use client";

import { useId, useRef } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { DOCTOR_ENTRIES_MAX } from "@acurexpress/core";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { emptyEntry, type EntryKind, type EntryValues } from "./entries";

/**
 * DP1: an editable list of education or experience entries. Controlled; the caller validates. Adding focuses the
 * new entry's first field, removing returns focus to Add.
 */
export function EntryList({
  kind,
  entries,
  onChange,
  errorFor,
  minimum = 0,
}: {
  kind: EntryKind;
  entries: EntryValues[];
  onChange: (entries: EntryValues[]) => void;
  /** The message for a field key such as "experience.0.start". */
  errorFor: (field: string) => string | null;
  /** Entries that cannot be removed (education requests need one). */
  minimum?: number;
}) {
  const t = useTranslations("portal.doctorEntries");
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const patch = (i: number, change: Partial<EntryValues>) =>
    onChange(entries.map((e, n) => (n === i ? { ...e, ...change } : e)));
  const focusLater = (selector: string) =>
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(selector)?.focus());
  return (
    <div ref={root} className="grid gap-3">
      {entries.map((e, i) => {
        const n = i + 1;
        const field = (
          name: "title" | "place" | "start" | "end",
          props: React.ComponentProps<"input"> = {},
          required = true,
        ) => (
          <Field
            label={t(`${kind}.${name}`)}
            required={required}
            optionalLabel={required ? undefined : t("optional")}
            error={errorFor(`${kind}.${i}.${name}`)}
          >
            {({ id: inputId, describedBy, invalid }) => (
              <input
                id={inputId}
                className={inputClass}
                value={e[name]}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                aria-required={required || undefined}
                onChange={(event) => patch(i, { [name]: event.target.value })}
                {...props}
              />
            )}
          </Field>
        );
        const year = { inputMode: "numeric", maxLength: 4, placeholder: "YYYY" } as const;
        return (
          <fieldset
            key={i}
            data-entry={i}
            className="grid min-w-0 gap-3 rounded-xl border border-line bg-page p-3 md:p-4"
          >
            <legend className="sr-only">{t(`${kind}.entry`, { n })}</legend>
            <div className="flex items-center justify-between gap-2">
              <p aria-hidden="true" className="text-sm font-semibold text-ink">
                {t(`${kind}.entry`, { n })}
              </p>
              {entries.length > minimum && (
                <button
                  type="button"
                  aria-label={t(`${kind}.remove`, { n })}
                  onClick={() => {
                    onChange(entries.filter((_, k) => k !== i));
                    focusLater("[data-add-entry]");
                  }}
                  className="-my-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-body hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {field("title")}
              {field("place")}
              {field("start", year, kind === "experience")}
              {!e.current && field("end", year)}
            </div>
            {kind === "experience" && (
              <label
                htmlFor={`${id}-${i}-current`}
                className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-2.5 text-sm text-ink"
              >
                <input
                  id={`${id}-${i}-current`}
                  type="checkbox"
                  checked={e.current}
                  onChange={(event) =>
                    patch(i, event.target.checked ? { current: true, end: "" } : { current: false })
                  }
                  className="size-5 accent-brand-blue"
                />
                {t("experience.current")}
              </label>
            )}
          </fieldset>
        );
      })}
      {entries.length < DOCTOR_ENTRIES_MAX ? (
        <button
          type="button"
          data-add-entry
          className={`${buttonClass.outline} w-fit`}
          onClick={() => {
            onChange([...entries, emptyEntry()]);
            focusLater(`[data-entry="${entries.length}"] input`);
          }}
        >
          <Plus aria-hidden="true" className="size-4" />
          {t(`${kind}.add`)}
        </button>
      ) : (
        <p data-add-entry tabIndex={-1} className="text-xs text-body">
          {t("full", { max: DOCTOR_ENTRIES_MAX })}
        </p>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { DOCTOR_CONDITIONS_MAX } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import type { ConditionOption } from "./data";

export function conditionName(o: ConditionOption, locale: string): string {
  return locale === "hi" ? o.hi : o.en;
}

/** DP1: conditions the doctor treats, chosen from HCQ's list only (no free text), in the doctor's order. */
export function ConditionsField({
  options,
  values,
  onChange,
  error,
}: {
  options: ConditionOption[];
  values: string[];
  onChange: (slugs: string[]) => void;
  error: string | null;
}) {
  const t = useTranslations("portal.doctorProfile");
  const tUi = useTranslations("portal.ui");
  const locale = useLocale();
  const [choice, setChoice] = useState("");
  const full = values.length >= DOCTOR_CONDITIONS_MAX;
  const name = (slug: string) => {
    const o = options.find((x) => x.slug === slug);
    return o ? conditionName(o, locale) : slug;
  };
  return (
    <Field
      label={t("conditions")}
      hint={full ? t("conditionsFull") : t("conditionsHint")}
      optionalLabel={tUi("optional")}
      error={error}
      counter={t("conditionsCount", { count: values.length, max: DOCTOR_CONDITIONS_MAX })}
    >
      {({ id, describedBy, invalid }) => (
        <div className="grid gap-2">
          {values.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {values.map((slug) => (
                <li
                  key={slug}
                  className="inline-flex min-h-11 items-center rounded-full bg-tint-blue pl-3 text-sm font-medium text-ink"
                >
                  {name(slug)}
                  <button
                    type="button"
                    aria-label={t("conditionRemove", { condition: name(slug) })}
                    onClick={() => {
                      onChange(values.filter((v) => v !== slug));
                      document.getElementById(id)?.focus();
                    }}
                    className="inline-flex size-11 items-center justify-center rounded-full text-body hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <select
              id={id}
              value={choice}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setChoice(e.target.value)}
              className={cn(inputClass, "min-w-0 flex-1")}
            >
              <option value="">{t("conditionsChoose")}</option>
              {options
                .filter((o) => !values.includes(o.slug))
                .map((o) => (
                  <option key={o.slug} value={o.slug}>
                    {conditionName(o, locale)}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className={buttonClass.outline}
              disabled={!choice || full}
              onClick={() => {
                onChange([...values, choice]);
                setChoice("");
              }}
            >
              {t("conditionsAdd")}
            </button>
          </div>
        </div>
      )}
    </Field>
  );
}

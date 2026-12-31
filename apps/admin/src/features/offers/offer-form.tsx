"use client";

import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { card, field, fieldLabel, primaryButton } from "@/lib/ui";
import { saveOffer } from "./actions";
import type { OfferForm as Values } from "./model";

type TextKey = Exclude<keyof Values, "kind" | "valueKind" | "firstVisitOnly" | "onSite">;

/** OF1: a draft offer. Saving never starts it. Money in whole rupees, times in IST. */
export function OfferForm({
  id,
  version,
  initial,
  maxSharePercent,
}: {
  id: string | null;
  version: number | null;
  initial: Values;
  maxSharePercent: number;
}) {
  const t = useTranslations("offers");
  const router = useRouter();
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const [bad, setBad] = useState<keyof Values | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setV((old) => ({ ...old, [key]: value }));
    if (bad === key) setBad(null);
    setNotice(null);
  };

  const text = (
    key: TextKey,
    more: { type?: string; hint?: string; numeric?: boolean; max?: number; area?: boolean } = {},
  ) => {
    const props = {
      id: `${uid}-${key}`,
      name: key,
      value: v[key],
      maxLength: more.max,
      "aria-invalid": bad === key || undefined,
      "aria-describedby":
        [more.hint && `${uid}-${key}-hint`, bad === key && `${uid}-${key}-error`]
          .filter(Boolean)
          .join(" ") || undefined,
      className: cn(field, more.area && "min-h-20 py-2", bad === key && "border-error"),
      onChange: (e: { target: { value: string } }) =>
        set(key, e.target.value as Values[typeof key]),
    };
    return (
      <div key={key}>
        <label htmlFor={props.id} className={fieldLabel}>
          {t(`form.${key}`)}
        </label>
        {more.area ? (
          <textarea {...props} />
        ) : (
          <input
            {...props}
            type={more.type ?? "text"}
            inputMode={more.numeric ? "numeric" : undefined}
          />
        )}
        {more.hint && (
          <p id={`${uid}-${key}-hint`} className="mt-1 text-sm text-body">
            {more.hint}
          </p>
        )}
        {bad === key && (
          <p id={`${uid}-${key}-error`} className="mt-1 text-sm font-semibold text-error">
            {t(`fieldErrors.${key}`)}
          </p>
        )}
      </div>
    );
  };
  const choice = <K extends "kind" | "valueKind">(key: K, options: readonly Values[K][]) => (
    <fieldset className="sm:col-span-2">
      <legend className="text-sm font-semibold text-ink">
        {t(key === "kind" ? "form.kind" : "form.valueKind")}
      </legend>
      <div className="mt-1.5 flex flex-wrap gap-x-5">
        {options.map((o) => (
          <label key={o} className="flex min-h-11 items-center gap-2 text-ink">
            <input
              type="radio"
              name={`${uid}-${key}`}
              className="size-5 accent-brand-blue"
              checked={v[key] === o}
              onChange={() => set(key, o)}
            />
            {t(`form.${key}_${o}` as "form.kind_code")}
          </label>
        ))}
      </div>
    </fieldset>
  );
  const tick = (key: "firstVisitOnly" | "onSite") => (
    <label className="flex min-h-11 items-center gap-2 text-ink sm:col-span-2">
      <input
        type="checkbox"
        className="size-5 accent-brand-blue"
        checked={v[key]}
        onChange={(e) => set(key, e.target.checked)}
      />
      {t(`form.${key}`)}
    </label>
  );

  return (
    <form
      ref={form}
      noValidate
      className="grid gap-3 md:gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        start(async () => {
          const r = await saveOffer({ id, version, form: v }).catch(() => null);
          if (r?.ok) {
            if (id) {
              setNotice({ ok: true, text: t("form.saved") });
              router.refresh();
            } else {
              // Next keeps this page alive in the background: "New offer" must not reopen with these values.
              setV(initial);
              router.push(`/offers/${r.id}`);
            }
            return;
          }
          if (r?.field) {
            const wrong = r.field;
            setBad(wrong);
            setNotice({ ok: false, text: t("errors.field", { field: t(`form.${wrong}`) }) });
            form.current?.querySelector<HTMLElement>(`[name="${wrong}"]`)?.focus();
          } else setNotice({ ok: false, text: t(`errors.${r?.error ?? "unavailable"}`) });
        });
      }}
    >
      <Part title={t("form.partWords")}>
        {text("name", { max: 80, hint: t("form.nameHint") })}
        <div className="hidden sm:block" />
        {text("titleEn", { max: 60, hint: t("form.titleHint") })}
        {text("titleHi", { max: 60 })}
        {text("lineEn", { max: 160 })}
        {text("lineHi", { max: 160 })}
      </Part>
      <Part title={t("form.partValue")}>
        {choice("kind", ["code", "automatic"])}
        {v.kind === "code" && text("code", { max: 20, hint: t("form.codeHint") })}
        {choice("valueKind", ["amount", "percent"])}
        {v.valueKind === "amount" ? (
          text("amount", { numeric: true })
        ) : (
          <>
            {text("percent", { numeric: true })}
            {text("maxDiscount", { numeric: true })}
          </>
        )}
        <p className="text-sm text-body sm:col-span-2">
          {t("form.share", { percent: maxSharePercent })}
        </p>
      </Part>
      <Part title={t("form.partLimits")}>
        {text("startsAt", { type: "datetime-local" })}
        {text("endsAt", { type: "datetime-local" })}
        {text("budget", { numeric: true, hint: t("form.budgetHint") })}
        {text("clinicBudget", { numeric: true, hint: t("form.clinicBudgetHint") })}
        {text("maxUses", { numeric: true })}
        {text("maxUsesPerAccount", { numeric: true })}
        {text("minFee", { numeric: true, hint: t("form.minFeeHint") })}
      </Part>
      <Part title={t("form.partWho")}>
        {tick("firstVisitOnly")}
        {tick("onSite")}
        <p className="text-sm text-body sm:col-span-2">{t("form.whoHint")}</p>
        {text("clinics", { area: true, hint: t("form.clinicsHint") })}
        {text("doctors", { area: true, hint: t("form.doctorsHint") })}
        {text("specialities", { area: true, hint: t("form.wordsHint") })}
        {text("cities", { area: true, hint: t("form.wordsHint") })}
      </Part>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryButton} disabled={pending}>
          {t("form.save")}
        </button>
        <p
          role={notice && !notice.ok ? "alert" : "status"}
          className={cn(
            "text-sm font-semibold",
            notice?.ok === false ? "text-error" : "text-green-ink",
          )}
        >
          {notice?.text}
        </p>
      </div>
    </form>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`${card} p-4 md:p-5`}>
      <h2 className="text-base font-bold text-ink md:text-lg">{title}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 md:gap-4">{children}</div>
    </section>
  );
}

"use client";

import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { formatDateTime } from "@/lib/age";
import { card, field, fieldLabel, focusRing, primaryButton, secondaryButton } from "@/lib/ui";
import { saveOffer, submitOffer } from "./actions";
import { offerValue } from "./describe";
import { inr, toIstInput, type OfferForm as Values } from "./model";
import { TargetPicker } from "./target-picker";
import { offerReach, TARGET_KEYS, type OfferTargets, type TargetKey } from "./targets";

type TextKey = Exclude<
  keyof Values,
  "kind" | "valueKind" | "firstVisitOnly" | "onSite" | TargetKey
>;
/** Letters and digits that are not mistaken for each other when read aloud. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const suggestCode = () =>
  "HCQ" +
  Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => CODE_LETTERS[n % 31]).join("");
const rupees = (n: number) => inr(n * 100);

/**
 * OF1: a draft offer. "Create offer" saves it, then asks before starting it, so what is confirmed is what was saved. Money in
 * whole rupees, times in IST.
 */
export function OfferForm({
  id,
  version,
  initial,
  targets,
  names = {},
  maxSharePercent,
}: {
  id: string | null;
  version: number | null;
  initial: Values;
  targets: OfferTargets;
  /** Names of the saved clinics and doctors, by reference. */
  names?: Record<string, string>;
  maxSharePercent: number;
}) {
  const t = useTranslations("offers");
  const router = useRouter();
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const [bad, setBad] = useState<keyof Values | null>(null);
  /** The draft as last saved; a new one gets its id with the first save. */
  const [saved, setSaved] = useState<{ id: string; version: number } | null>(
    id && version !== null ? { id, version } : null,
  );
  const [asking, setAsking] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [everywhere, setEverywhere] = useState(() =>
    TARGET_KEYS.every((k) => initial[k].length === 0),
  );
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setV((old) => ({ ...old, [key]: value }));
    if (bad === key) setBad(null);
    setNotice(null);
  };

  const text = (
    key: TextKey,
    more: {
      type?: string;
      hint?: string;
      numeric?: boolean;
      max?: number;
      /** One-tap values under the field. */
      quick?: { label: string; value: () => string }[];
    } = {},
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
      className: cn(field, bad === key && "border-error"),
      onChange: (e: { target: { value: string } }) =>
        set(key, e.target.value as Values[typeof key]),
    };
    return (
      <div key={key}>
        <label htmlFor={props.id} className={fieldLabel}>
          {t(`form.${key}`)}
        </label>
        <input
          {...props}
          type={more.type ?? "text"}
          inputMode={more.numeric ? "numeric" : undefined}
        />
        {more.quick && (
          <div
            role="group"
            aria-label={t("form.quick", { field: t(`form.${key}`) })}
            className="mt-1.5 flex flex-wrap gap-1.5"
          >
            {more.quick.map((q) => (
              <button
                key={q.label}
                type="button"
                className={cn(
                  "min-h-9 cursor-pointer rounded-full border border-line bg-panel px-3 text-sm font-semibold text-brand-blue hover:bg-tint-blue-soft pointer-coarse:min-h-11",
                  focusRing,
                )}
                onClick={() => set(key, q.value() as Values[typeof key])}
              >
                {q.label}
              </button>
            ))}
          </div>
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
  const either = (
    legend: string,
    on: boolean,
    labels: [string, string],
    change: (first: boolean) => void,
    group: string,
  ) => (
    <fieldset className="sm:col-span-2">
      <legend className="text-sm font-semibold text-ink">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-x-5">
        {labels.map((label, i) => (
          <label key={label} className="flex min-h-11 items-center gap-2 text-ink">
            <input
              type="radio"
              name={`${uid}-${group}`}
              className="size-5 accent-brand-blue"
              checked={on === (i === 0)}
              onChange={() => change(i === 0)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
  const quickAmounts = (amounts: number[]) =>
    amounts.map((n) => ({ label: rupees(n), value: () => String(n) }));
  const picker = (key: TargetKey) => (
    <TargetPicker
      key={key}
      name={key}
      options={targets[key]}
      selected={v[key]}
      names={names}
      onChange={(next) => set(key, next)}
      {...(key === "clinics" || key === "doctors"
        ? {
            cities: targets.cities,
            specialities: targets.specialities,
            capped: targets.capped[key],
          }
        : {})}
      error={bad === key ? t(`fieldErrors.${key}`) : null}
    />
  );
  const chosenNone = TARGET_KEYS.every((k) => v[k].length === 0);
  const reach = offerReach(targets, v);

  /** Saves what is on screen; false when it was refused (the notice says why). */
  const save = async (): Promise<{ id: string; version: number } | null> => {
    if (!everywhere && chosenNone) {
      setNotice({ ok: false, text: t("form.chooseSome") });
      form.current?.querySelector<HTMLElement>('[name="cities"]')?.focus();
      return null;
    }
    const r = await saveOffer({
      id: saved?.id ?? null,
      version: saved?.version ?? null,
      form: v,
    }).catch(() => null);
    if (r?.ok) {
      setSaved({ id: r.id, version: r.version });
      return r;
    }
    if (r?.field) {
      const wrong = r.field;
      setBad(wrong);
      setNotice({ ok: false, text: t("errors.field", { field: t(`form.${wrong}`) }) });
      form.current?.querySelector<HTMLElement>(`[name="${wrong}"]`)?.focus();
    } else setNotice({ ok: false, text: t(`errors.${r?.error ?? "unavailable"}`) });
    return null;
  };
  /** On to the offer's own page. Next keeps this one alive: "New offer" must not reopen with these values. */
  const leave = (to: string) => {
    if (id) return router.refresh();
    setV(initial);
    setSaved(null);
    setEverywhere(true);
    setNotice(null);
    router.push(`/offers/${to}`);
  };
  const create = () => {
    if (pending) return;
    start(async () => {
      if (!(await save())) return;
      setStartError(null);
      setAsking(true);
    });
  };

  return (
    <form
      ref={form}
      noValidate
      className="grid gap-3 md:gap-4 [&_button]:scroll-mb-40 [&_input]:scroll-mb-40"
      onSubmit={(e) => {
        e.preventDefault();
        create();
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
        {v.kind === "code" &&
          text("code", {
            max: 20,
            hint: t("form.codeHint"),
            quick: [{ label: t("form.suggestCode"), value: suggestCode }],
          })}
        {choice("valueKind", ["amount", "percent"])}
        {v.valueKind === "amount" ? (
          text("amount", { numeric: true, quick: quickAmounts([50, 100, 150, 200]) })
        ) : (
          <>
            {text("percent", {
              numeric: true,
              quick: [10, 20, 25, 50].map((n) => ({ label: `${n}%`, value: () => String(n) })),
            })}
            {text("maxDiscount", { numeric: true, quick: quickAmounts([50, 100, 200]) })}
          </>
        )}
        <p className="text-sm text-body sm:col-span-2">
          {t("form.share", { percent: maxSharePercent })}
        </p>
      </Part>
      <Part title={t("form.partLimits")}>
        {text("startsAt", { type: "datetime-local" })}
        {text("endsAt", {
          type: "datetime-local",
          quick: [7, 30, 90].map((days) => ({
            label: t("form.days", { count: days }),
            value: () => {
              const from = Date.parse(`${v.startsAt}:00+05:30`);
              return toIstInput((Number.isNaN(from) ? Date.now() : from) + days * 86_400_000);
            },
          })),
        })}
        {text("budget", {
          numeric: true,
          hint: t("form.budgetHint"),
          quick: quickAmounts([5000, 10000, 50000]),
        })}
        {text("clinicBudget", {
          numeric: true,
          hint: t("form.clinicBudgetHint"),
          quick: [
            ...quickAmounts([1000, 5000]),
            { label: t("form.sameAsTotal"), value: () => v.budget },
          ],
        })}
        {text("maxUses", {
          numeric: true,
          quick: [50, 100, 500].map((n) => ({ label: String(n), value: () => String(n) })),
        })}
        {text("maxUsesPerAccount", { numeric: true })}
        {text("minFee", { numeric: true, hint: t("form.minFeeHint") })}
      </Part>
      <Part title={t("form.partWho")}>
        {either(
          t("form.patients"),
          !v.firstVisitOnly,
          [t("form.patientsAll"), t("form.firstVisitOnly")],
          (all) => set("firstVisitOnly", !all),
          "patients",
        )}
        {either(
          t("form.where"),
          everywhere,
          [t("form.whereAll"), t("form.whereSome")],
          (all) => {
            setEverywhere(all);
            setNotice(null);
            if (all) setV((old) => ({ ...old, ...NO_TARGETS }));
          },
          "where",
        )}
        {!everywhere && (
          <>
            <p className="text-sm text-body sm:col-span-2">{t("form.whoHint")}</p>
            {TARGET_KEYS.map(picker)}
          </>
        )}
        <p
          role="status"
          className={cn(
            "text-sm font-semibold sm:col-span-2",
            reach?.clinics === 0 ? "text-error" : "text-ink",
          )}
        >
          {reach && (everywhere || !chosenNone)
            ? reach.clinics === 0
              ? t("form.reachNone")
              : t("form.reach", reach)
            : null}
        </p>
        <p className="text-sm text-body sm:col-span-2">{t("form.optIn")}</p>
        <label className="flex min-h-11 items-center gap-2 text-ink sm:col-span-2">
          <input
            type="checkbox"
            className="size-5 accent-brand-blue"
            checked={v.onSite}
            onChange={(e) => set("onSite", e.target.checked)}
          />
          {t("form.onSite")}
        </label>
      </Part>
      {/* Always in reach; on phones it sits above the bottom menu. */}
      <div
        className={`${card} sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-x-3 gap-y-2 p-3 lg:bottom-3`}
      >
        <button type="submit" className={primaryButton} disabled={pending}>
          {t("form.create")}
        </button>
        <button
          type="button"
          className={secondaryButton}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await save();
              if (!r) return;
              if (id) setNotice({ ok: true, text: t("form.saved") });
              leave(r.id);
            })
          }
        >
          {t("form.save")}
        </button>
        <p
          role={notice && !notice.ok ? "alert" : "status"}
          className={cn(
            "min-w-0 text-sm font-semibold empty:hidden",
            notice?.ok === false ? "text-error" : "text-green-ink",
          )}
        >
          {notice?.text}
        </p>
      </div>
      <ConfirmDialog
        trigger={null}
        open={asking}
        onOpenChange={(open) => {
          setAsking(open);
          // Not started: it stays a draft, on its own page.
          if (!open && saved) leave(saved.id);
        }}
        title={t("act.start.title")}
        body={t("act.start.body", {
          terms: t("act.terms", {
            value: offerValue(
              v.valueKind === "percent"
                ? {
                    amountPaise: null,
                    percent: Number(v.percent),
                    maxDiscountPaise: Number(v.maxDiscount) * 100,
                  }
                : { amountPaise: Number(v.amount) * 100, percent: null, maxDiscountPaise: null },
              t,
            ),
            budget: rupees(Number(v.budget)),
            from: formatDateTime(`${v.startsAt}:00+05:30`),
            to: formatDateTime(`${v.endsAt}:00+05:30`),
          }),
        })}
        confirmLabel={t("act.start.label")}
        pending={pending}
        error={startError}
        onConfirm={(_reason, close) =>
          start(async () => {
            if (!saved) return;
            const r = await submitOffer(saved).catch(() => null);
            if (r?.ok) return close();
            setStartError(
              r?.field
                ? t("errors.field", { field: t(`form.${r.field}`) })
                : t(`errors.${r?.error ?? "unavailable"}`),
            );
          })
        }
      />
    </form>
  );
}

const NO_TARGETS: Pick<Values, TargetKey> = {
  cities: [],
  specialities: [],
  clinics: [],
  doctors: [],
};

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`${card} p-4 md:p-5`}>
      <h2 className="text-base font-bold text-ink md:text-lg">{title}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 md:gap-4">{children}</div>
    </section>
  );
}

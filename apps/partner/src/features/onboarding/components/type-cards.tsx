"use client";

import { Building2, Stethoscope, Store } from "lucide-react";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { PARTNER_TYPES, type PartnerType } from "@acurexpress/core";
import { cn, InlineAlert } from "@acurexpress/ui";
import { createApplication } from "../actions";
import { useRouter } from "@/i18n/navigation";

/** Three large cards; choosing one creates the draft (docs/specs/partner-t5-screens.md §7). */
export function TypeCards({
  preselected,
  disabled,
}: {
  preselected: PartnerType | null;
  disabled: boolean;
}) {
  const t = useTranslations("onboarding.start");
  const tTypes = useTranslations("partnerTypes");
  const tErrors = useTranslations("errors");
  const [chosen, setChosen] = useState<PartnerType | null>(preselected);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const choose = (type: PartnerType) =>
    startTransition(async () => {
      setChosen(type);
      setError(null);
      const result = await createApplication({ type });
      if (result.ok) return router.push("/onboarding");
      else {
        const key = result.error as Parameters<typeof tErrors>[0];
        setError(tErrors.has(key) ? tErrors(key) : tErrors("unavailable"));
      }
    });

  return (
    <div>
      <ul className="grid gap-4 md:grid-cols-3">
        {PARTNER_TYPES.map((type) => (
          <li key={type}>
            <button
              type="button"
              disabled={disabled || pending}
              aria-pressed={chosen === type}
              onClick={() => choose(type)}
              className={cn(
                "flex min-h-40 w-full flex-col items-start rounded-2xl border border-line bg-panel p-4 text-left shadow-[var(--shadow-panel)] hover:border-brand-blue hover:bg-tint-blue-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:opacity-60 md:p-5",
                chosen === type && "border-2 border-brand-blue bg-tint-blue-soft",
              )}
            >
              <span
                aria-hidden="true"
                className="mb-3 inline-flex size-12 items-center justify-center rounded-xl bg-tint-blue text-brand-blue md:mb-4"
              >
                {type === "shop" ? (
                  <Store className="size-6" />
                ) : type === "clinic" ? (
                  <Building2 className="size-6" />
                ) : (
                  <Stethoscope className="size-6" />
                )}
              </span>
              <span className="text-lg font-bold text-ink">{tTypes(type)}</span>
              <span className="mt-1 text-sm text-body">{t(type)}</span>
              <span className="mt-auto inline-flex items-center gap-1.5 pt-3 font-semibold text-brand-blue md:pt-4">
                {pending && chosen === type ? t("creating") : t("choose")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && <InlineAlert className="mt-3 md:mt-4">{error}</InlineAlert>}
    </div>
  );
}

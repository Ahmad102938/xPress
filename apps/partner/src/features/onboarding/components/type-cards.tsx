"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { PARTNER_TYPES, type PartnerType } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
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
                "panel flex min-h-32 w-full flex-col items-start p-5 text-left focus-visible:outline-2 focus-visible:outline-brand-blue disabled:opacity-60",
                chosen === type && "border-2 border-brand-blue",
              )}
            >
              <span className="text-lg font-bold text-ink">{tTypes(type)}</span>
              <span className="mt-1 text-sm text-body">{t(type)}</span>
              <span className="mt-4 font-semibold text-brand-blue">
                {pending && chosen === type ? t("creating") : t("choose")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-error bg-panel p-3 text-sm text-error"
        >
          {error}
        </p>
      )}
    </div>
  );
}

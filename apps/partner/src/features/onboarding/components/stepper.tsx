import { getTranslations } from "next-intl/server";

const STEPS = ["account", "details", "documents", "review"] as const;
export type OnboardingStep = (typeof STEPS)[number];

/** 1 Account (done), 2 Business details, 3 Documents, 4 Review & submit. Text, not colour alone. */
export async function Stepper({ current }: { current: OnboardingStep }) {
  const t = await getTranslations("onboarding.stepper");
  const index = STEPS.indexOf(current);
  return (
    <nav aria-label={t("label")} className="mt-6">
      <ol className="flex flex-wrap gap-2">
        {STEPS.map((step, i) => (
          <li
            key={step}
            aria-current={i === index ? "step" : undefined}
            className={`flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm ${
              i === index
                ? "border-brand-blue font-bold text-brand-blue"
                : i < index
                  ? "border-line text-ink"
                  : "border-line text-muted"
            }`}
          >
            <span aria-hidden="true">{i < index ? "✓" : i + 1}</span>
            {t(step)}
            {i < index && <span className="sr-only">({t("done")})</span>}
            {i === index && <span className="sr-only">({t("current")})</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

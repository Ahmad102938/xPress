import { Check } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";

const STEPS = ["account", "details", "documents", "review"] as const;
export type OnboardingStep = (typeof STEPS)[number];

/** 1 Account (done), 2 Business details, 3 Documents, 4 Review & submit. Text, not colour alone. */
export async function Stepper({ current }: { current: OnboardingStep }) {
  const t = await getTranslations("onboarding.stepper");
  const index = STEPS.indexOf(current);
  return (
    <nav aria-label={t("label")} className="mt-4 md:mt-6">
      <ol className="grid grid-cols-4">
        {STEPS.map((step, i) => {
          const done = i < index;
          const now = i === index;
          return (
            <li
              key={step}
              aria-current={now ? "step" : undefined}
              className="relative flex flex-col items-center gap-2 text-center"
            >
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-5 right-1/2 h-0.5 w-full -translate-y-1/2",
                    i <= index ? "bg-brand-blue" : "bg-line",
                  )}
                />
              )}
              <span
                aria-hidden="true"
                className={cn(
                  "relative z-10 inline-flex size-10 items-center justify-center rounded-full text-sm font-bold",
                  done && "bg-brand-blue text-white",
                  now && "bg-deep-blue text-white ring-4 ring-tint-blue",
                  !done && !now && "bg-panel text-body ring-1 ring-line",
                )}
              >
                {done ? <Check className="size-5" /> : i + 1}
              </span>
              <span
                className={cn(
                  "px-1 text-xs leading-tight max-[375px]:px-0 max-[359px]:tracking-tighter sm:text-sm",
                  now ? "font-bold text-deep-blue" : done ? "font-semibold text-ink" : "text-body",
                )}
              >
                {t(step)}
                {done && <span className="sr-only"> ({t("done")})</span>}
                {now && <span className="sr-only"> ({t("current")})</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

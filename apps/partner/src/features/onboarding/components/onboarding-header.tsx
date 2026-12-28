import { ClipboardCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Stepper, type OnboardingStep } from "./stepper";

/** Page header with the icon, the congratulations line and the stepper. */
export async function OnboardingHeader({
  step,
  reason,
  paused,
}: {
  step: OnboardingStep;
  reason: string | null;
  paused: boolean;
}) {
  const t = await getTranslations("onboarding");
  return (
    <header className="mb-4 rounded-3xl border border-line bg-gradient-to-br from-tint-blue to-tint-blue-soft p-4 sm:p-7 md:mb-6">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-blue text-white shadow-sm"
        >
          <ClipboardCheck className="size-6" />
        </span>
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            {t("page.congrats")}
          </h1>
          <p className="mt-1 text-body">{t("page.sub")}</p>
        </div>
      </div>
      <Stepper current={step} />
      {reason && (
        <div
          role="status"
          className="mt-3.5 rounded-2xl border border-warning bg-warning-bg p-4 md:mt-5"
        >
          <p className="font-bold text-ink">{t("needsChanges.title")}</p>
          <p className="mt-1 text-ink">{reason}</p>
        </div>
      )}
      {paused && (
        <p
          role="status"
          className="mt-3.5 rounded-2xl border border-warning bg-warning-bg p-3 text-sm text-ink md:mt-5"
        >
          {t("page.paused")}
        </p>
      )}
    </header>
  );
}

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
    <header className="mb-6">
      <div className="flex items-start gap-3">
        <ClipboardCheck aria-hidden="true" className="mt-1 size-8 shrink-0 text-brand-blue" />
        <div>
          <h1 className="text-2xl font-extrabold text-ink">{t("page.congrats")}</h1>
          <p className="mt-1 text-body">{t("page.sub")}</p>
        </div>
      </div>
      <Stepper current={step} />
      {reason && (
        <div role="status" className="mt-4 rounded-md border border-warning bg-warning-bg p-4">
          <p className="font-bold text-ink">{t("needsChanges.title")}</p>
          <p className="mt-1 text-ink">{reason}</p>
        </div>
      )}
      {paused && (
        <p
          role="status"
          className="mt-4 rounded-md border border-warning bg-warning-bg p-3 text-sm text-ink"
        >
          {t("page.paused")}
        </p>
      )}
    </header>
  );
}

"use client";

import { useState } from "react";
import { CircleCheck, CircleDashed, ClipboardCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { Link, useRouter } from "@/i18n/navigation";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { StatusBadge, type Tone } from "@/features/portal-shell/ui/status-badge";
import { workspaceHref } from "@/portal/nav";
import { submitClinicProfile } from "./actions";
import type { ClinicProfileData } from "./data";

const STEPS = ["description", "hours", "location", "licence"] as const;
const TONE: Record<ClinicProfileData["review"]["state"], Tone> = {
  draft: "neutral",
  in_review: "info",
  changes_requested: "warning",
  approved: "success",
  paused: "danger",
};

/** C2b-3b: the clinic profile's HCQ review state, its checklist and "Submit for HCQ review". */
export function ProfileReview({
  workspaceId,
  review,
}: {
  workspaceId: string;
  review: ClinicProfileData["review"];
}) {
  const t = useTranslations("portal.clinicReview");
  const tStatus = useTranslations("portal.profileState.states");
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const canSubmit = review.state === "draft" || review.state === "changes_requested";
  const submit = async () => {
    setBusy(true);
    const result = await submitClinicProfile({ workspaceId }).catch(
      () => ({ ok: false, error: "unavailable" }) as const,
    );
    setBusy(false);
    if (!result.ok) {
      const key = tErr.has(result.error as never) ? result.error : "unavailable";
      toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      return;
    }
    toast({ variant: "success", title: t("submitted") });
    router.refresh();
  };
  return (
    <Card
      title={t("title")}
      icon={ClipboardCheck}
      action={<StatusBadge tone={TONE[review.state]} label={tStatus(review.state)} />}
    >
      <div className="grid gap-3 px-4 pb-5 text-sm sm:px-5">
        <p className="text-ink">
          {review.state === "changes_requested"
            ? t("changes_requested", { reason: review.reason ?? "" })
            : t(review.state)}
        </p>
        {canSubmit && (
          <>
            <h3 className="font-semibold text-ink">{t("stepsTitle")}</h3>
            <ul className="grid gap-2">
              {STEPS.map((step) => {
                const done = !review.missing.includes(step);
                return (
                  <li key={step} className="flex items-center gap-2">
                    {done ? (
                      <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-green-ink" />
                    ) : (
                      <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-body" />
                    )}
                    <span className="sr-only">{done ? t("done") : t("todo")}: </span>
                    <span className={done ? "text-body" : "text-ink"}>{t(`steps.${step}`)}</span>
                    {!done && step === "hours" && (
                      <Link
                        href={workspaceHref(workspaceId, "clinic/schedule")}
                        className="font-semibold text-brand-blue underline-offset-4 hover:underline"
                      >
                        {t("goHours")}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
            <div>
              <button
                type="button"
                className={buttonClass.primary}
                disabled={busy || review.missing.length > 0}
                onClick={() => void submit()}
              >
                {t("submit")}
              </button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

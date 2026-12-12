"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, MessageSquareWarning } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card } from "@/lib/ui";
import { decideClinicProfile } from "../actions";
import type { ClinicDetail } from "../data";

/** C2b-3b: the clinic profile review: state, missing steps, Approve or Ask for changes (reason). */
export function ClinicReview({
  clinicId,
  review,
  canDecide,
  reasonMinChars,
}: {
  clinicId: string;
  review: ClinicDetail["review"];
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("clinics.review");
  const tState = useTranslations("clinics.profileStates");
  const tErr = useTranslations("clinics.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const decide = (decision: "approve" | "changes", reason: string, close: () => void) =>
    start(async () => {
      const result = await decideClinicProfile({ clinicId, decision, reason });
      if (!result.ok) return setError({ key: decision, message: tErr(result.error) });
      setError(null);
      close();
      router.refresh();
    });
  const state = (["draft", "in_review", "changes_requested", "approved", "paused"] as const).find(
    (s) => s === review.state,
  );
  return (
    <section aria-labelledby="review-title" className={`${card} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="review-title" className="text-lg font-bold text-ink">
          {t("title")}
        </h2>
        <span className="rounded-full bg-tint-blue-soft px-2 py-0.5 text-xs font-semibold text-deep-blue">
          {state ? tState(state) : review.state}
        </span>
      </div>
      {review.state === "changes_requested" && review.reason && (
        <p className="mt-2 text-sm text-ink">{t("reasonShown", { reason: review.reason })}</p>
      )}
      <h3 className="mt-3 text-sm font-bold text-ink">{t("missingTitle")}</h3>
      {review.missing.length === 0 ? (
        <p className="text-sm text-body">{t("none")}</p>
      ) : (
        <ul className="mt-1 list-disc pl-5 text-sm text-ink">
          {review.missing.map((m) => (
            <li key={m}>
              {["description", "hours", "location", "licence"].includes(m)
                ? t(`steps.${m}` as never)
                : m}
            </li>
          ))}
        </ul>
      )}
      {review.state === "in_review" && canDecide && (
        <div className="mt-3 flex flex-wrap gap-2">
          <ConfirmDialog
            trigger={
              <Button type="button" className="min-h-11 gap-2">
                <CircleCheck aria-hidden="true" className="size-4" />
                {t("approve")}
              </Button>
            }
            title={t("approveTitle")}
            body={t("approveBody")}
            confirmLabel={t("approve")}
            pending={pending}
            error={error?.key === "approve" ? error.message : null}
            onConfirm={(_r, close) => decide("approve", "", close)}
          />
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline" className="min-h-11 gap-2">
                <MessageSquareWarning aria-hidden="true" className="size-4" />
                {t("changes")}
              </Button>
            }
            title={t("changesTitle")}
            body={t("changesBody")}
            confirmLabel={t("changes")}
            reasonMinChars={reasonMinChars}
            pending={pending}
            error={error?.key === "changes" ? error.message : null}
            onConfirm={(reason, close) => decide("changes", reason, close)}
          />
        </div>
      )}
    </section>
  );
}

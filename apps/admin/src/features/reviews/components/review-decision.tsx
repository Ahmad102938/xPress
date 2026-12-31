"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { primaryButton, secondaryButton } from "@/lib/ui";
import { decideReview, type ReviewDecision } from "../actions";
import type { ReviewErrorKey } from "../data";

/** Approve, reject or keep one review. Each opens a dialog that says what happens. */
export function ReviewDecisionButtons({
  id,
  version,
  status,
  reported,
  reasonMinChars,
  doctor,
}: {
  id: string;
  version: number;
  status: "pending" | "approved";
  reported: boolean;
  reasonMinChars: number;
  doctor: string;
}) {
  const t = useTranslations("reviews");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ on: ReviewDecision; key: ReviewErrorKey } | null>(null);
  const sending = useRef(false);

  const decide = (decision: ReviewDecision) => (reason: string, close: () => void) => {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    start(async () => {
      try {
        const r = await decideReview({ id, version, decision, reason });
        if (r.ok) {
          close();
          router.refresh();
        } else setError({ on: decision, key: r.error });
      } catch {
        setError({ on: decision, key: "unavailable" });
      } finally {
        sending.current = false;
      }
    });
  };
  const errorOf = (d: ReviewDecision) => (error?.on === d ? t(`errors.${error.key}`) : null);
  const about = <span className="sr-only">: {doctor}</span>;
  const refuse = status === "pending" ? t("reject") : t("takeDown");

  return (
    <div className="flex flex-wrap gap-2">
      {status === "pending" && (
        <ConfirmDialog
          trigger={
            <button type="button" className={primaryButton}>
              {t("approve")}
              {about}
            </button>
          }
          title={t("approveTitle")}
          body={t("approveBody")}
          confirmLabel={t("approve")}
          pending={pending}
          error={errorOf("approve")}
          onConfirm={decide("approve")}
        />
      )}
      {reported && (
        <ConfirmDialog
          trigger={
            <button type="button" className={primaryButton}>
              {t("keep")}
              {about}
            </button>
          }
          title={t("keepTitle")}
          body={t("keepBody")}
          confirmLabel={t("keep")}
          pending={pending}
          error={errorOf("keep")}
          onConfirm={decide("keep")}
        />
      )}
      <ConfirmDialog
        trigger={
          <button type="button" className={secondaryButton}>
            {refuse}
            {about}
          </button>
        }
        title={t("rejectTitle")}
        body={t("rejectBody")}
        confirmLabel={refuse}
        reasonMinChars={reasonMinChars}
        pending={pending}
        error={errorOf("reject")}
        onConfirm={decide("reject")}
      />
    </div>
  );
}

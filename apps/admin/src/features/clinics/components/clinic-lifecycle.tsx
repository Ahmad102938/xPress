"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { card } from "@/lib/ui";
import { setClinicLifecycle } from "../actions";
import type { ClinicDetail } from "../data";

type Action = "pause" | "resume" | "close" | "reopen";

/** C10a (docs/specs/clinic-c10a-pause-close-offboarding.md §6): pause, resume, close, reopen with a reason. */
export function ClinicLifecycle({
  clinicId,
  lifecycle,
  canDecide,
  reasonMinChars,
}: {
  clinicId: string;
  lifecycle: ClinicDetail["lifecycle"];
  canDecide: boolean;
  reasonMinChars: number;
}) {
  const t = useTranslations("clinics.lifecycle");
  const tErr = useTranslations("clinics.errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ key: Action; message: string } | null>(null);
  const act = (action: Action, reason: string, close: () => void) =>
    start(async () => {
      const r = await setClinicLifecycle({ clinicId, action, reason });
      if (!r.ok) {
        const message = t.has(`errors.${r.error}` as never)
          ? t(`errors.${r.error}` as never)
          : tErr(r.error);
        return setError({ key: action, message });
      }
      setError(null);
      close();
      router.refresh();
    });
  const actions: Action[] =
    lifecycle.state === "closed"
      ? ["reopen"]
      : lifecycle.state === "paused"
        ? lifecycle.pausedSide === "hcq"
          ? ["resume", "close"]
          : ["pause", "resume", "close"]
        : ["pause", "close"];
  const text =
    lifecycle.state === "closed"
      ? t("closed", { reason: lifecycle.closeReason ?? "" })
      : lifecycle.state === "paused"
        ? lifecycle.pausedSide === "hcq"
          ? t("pausedHcq", { reason: lifecycle.pauseReason ?? "" })
          : t("pausedClinic")
        : t("open");
  return (
    <section aria-labelledby="lifecycle-title" className={`${card} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="lifecycle-title" className="text-lg font-bold text-ink">
          {t("title")}
        </h2>
        <span className="rounded-full bg-tint-blue-soft px-2 py-0.5 text-xs font-semibold text-deep-blue">
          {t(`states.${lifecycle.state}`)}
        </span>
      </div>
      <p className="mt-2 text-sm text-ink">{text}</p>
      {canDecide && (
        <div className="mt-3 flex flex-wrap gap-2">
          {actions.map((a) => (
            <ConfirmDialog
              key={a}
              trigger={
                <Button type="button" variant="outline" className="min-h-11">
                  {t(a)}
                </Button>
              }
              title={t(`${a}Title`)}
              body={t(`${a}Body`)}
              confirmLabel={t(a)}
              reasonMinChars={reasonMinChars}
              pending={pending}
              error={error?.key === a ? error.message : null}
              onConfirm={(reason, close) => act(a, reason, close)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

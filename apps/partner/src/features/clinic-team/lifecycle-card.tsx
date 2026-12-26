"use client";

import { useState } from "react";
import { PauseCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { StatusBadge } from "@/features/portal-shell/ui/status-badge";
import { setClinicPaused } from "./actions";
import type { ClinicLifecycle } from "./data";

/**
 * C10a (docs/specs/clinic-c10a-pause-close-offboarding.md §6): pause or resume bookings; HCQ pauses and closures
 * are shown with their reason. Rules live in clinic_set_paused.
 */
export function LifecycleCard({
  workspaceId,
  lifecycle,
  bookingOpen = false,
}: {
  workspaceId: string;
  lifecycle: ClinicLifecycle;
  /** BP0a B1: HCQ's booking switch; while closed the card says the clinic is listed, not bookable. */
  bookingOpen?: boolean;
}) {
  const t = useTranslations("portal.clinicLifecycle");
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const paused = lifecycle.state === "paused";
  const run = async () => {
    setBusy(true);
    const result = await setClinicPaused({ workspaceId, paused: !paused }).catch(
      () => ({ ok: false, error: "unavailable" }) as const,
    );
    setBusy(false);
    // A repeated click finds the clinic already in the wanted state: treat it as done.
    if (!result.ok && result.error !== "invalid_transition") {
      const key = tErr.has(result.error as never) ? result.error : "unavailable";
      toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
      return;
    }
    toast({ variant: "success", title: paused ? t("resumed") : t("pausedDone") });
    router.refresh();
  };
  const badge =
    lifecycle.state === "closed" ? (
      <StatusBadge tone="danger" label={t("stateClosed")} />
    ) : paused ? (
      <StatusBadge tone="warning" label={t("statePaused")} />
    ) : (
      <StatusBadge tone="success" label={t("stateOpen")} />
    );
  return (
    <Card title={t("title")} icon={PauseCircle} action={badge}>
      <div className="grid gap-3 px-4 pb-5 text-sm sm:px-5">
        {lifecycle.state === "closed" ? (
          <p role="status" className="text-ink">
            {t("closed", { reason: lifecycle.closeReason ?? "" })}
          </p>
        ) : paused && lifecycle.pausedSide === "hcq" ? (
          <p role="status" className="text-ink">
            {t("pausedByHcq", { reason: lifecycle.pauseReason ?? "" })}
          </p>
        ) : (
          <>
            <p className="text-ink">
              {paused ? t("pausedByClinic") : bookingOpen ? t("openText") : t("openTextClosed")}
            </p>
            <button
              type="button"
              className={paused ? buttonClass.primary : buttonClass.outline}
              disabled={busy}
              onClick={run}
            >
              {paused ? t("resume") : t("pause")}
            </button>
          </>
        )}
      </div>
    </Card>
  );
}

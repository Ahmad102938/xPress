"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { setAppointmentStatus } from "./actions";
import type { PartnerAppointment } from "./data";

type Code = "patient_request" | "doctor_unavailable" | "clinic_closed" | "other";

/**
 * C7c §5.6 (C7a/BP0a rules): Arrived, Completed, No-show and Cancel with a reason, shown only from the database's
 * `can_*` keys. After an action the page refreshes in place.
 */
export function AppointmentActions({
  workspaceId,
  side,
  visit,
}: {
  workspaceId: string;
  side: "clinic" | "doctor";
  visit: Pick<PartnerAppointment, "id" | "patientName" | "can" | "status">;
}) {
  const t = useTranslations("portal.appointments");
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const cancelCodes: Code[] =
    side === "clinic"
      ? ["doctor_unavailable", "clinic_closed", "patient_request", "other"]
      : ["doctor_unavailable", "other"];
  const [code, setCode] = useState<Code>(cancelCodes[0]!);
  const act = async (
    status: "checked_in" | "completed" | "no_show" | "cancelled",
    c: Code | null,
  ) => {
    const r = await setAppointmentStatus(side, { workspaceId, id: visit.id, status, code: c });
    if (!r.ok) {
      toast({
        variant: "error",
        title: t("errorTitle"),
        description: tErr.has(r.error as never) ? tErr(r.error as never) : tErr("unavailable"),
      });
      return false;
    }
    toast({ variant: "success", title: t(`done.${status}`) });
    router.refresh();
    return true;
  };
  const { can } = visit;
  // OF1: the clinic corrects a wrong outcome; an offer's repayment follows the corrected one.
  const correctTo =
    side === "clinic" && can.correct
      ? visit.status === "completed"
        ? "no_show"
        : visit.status === "no_show"
          ? "completed"
          : null
      : null;
  if (correctTo)
    return (
      <div className="grid justify-items-start gap-2">
        <p className="text-sm text-body">{t("correct.hint")}</p>
        <ConfirmDialog
          trigger={
            <button type="button" className={buttonClass.outline}>
              {t(`correct.${correctTo}.label`)}
            </button>
          }
          title={t(`correct.${correctTo}.title`)}
          description={t(`correct.${correctTo}.body`)}
          confirmLabel={t(`correct.${correctTo}.label`)}
          destructive={false}
          onConfirm={() => act(correctTo, null)}
        />
      </div>
    );
  if (!can.checkIn && !can.complete && !can.noShow && !can.cancel)
    return <p className="text-body">{t("detail.noActions")}</p>;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {can.checkIn && (
          <button
            type="button"
            className={buttonClass.primary}
            onClick={() => void act("checked_in", null)}
          >
            {t("arrived")}
          </button>
        )}
        {can.complete && (
          <button
            type="button"
            className={buttonClass.outline}
            onClick={() => void act("completed", null)}
          >
            {t("completed")}
          </button>
        )}
        {can.noShow && (
          <button
            type="button"
            className={buttonClass.outline}
            onClick={() => void act("no_show", null)}
          >
            {t("noShow")}
          </button>
        )}
      </div>
      {can.cancel && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm font-semibold text-ink">
            {t("reasonLabel")}
            <select
              className="min-h-11 rounded-md border border-line bg-panel px-2 font-normal"
              value={code}
              onChange={(e) => setCode(e.target.value as Code)}
            >
              {cancelCodes.map((c) => (
                <option key={c} value={c}>
                  {t(`codes.${c}`)}
                </option>
              ))}
            </select>
          </label>
          <ConfirmDialog
            trigger={
              <button type="button" className={buttonClass.danger}>
                {t("cancel")}
              </button>
            }
            title={t("cancelTitle")}
            description={t("cancelBody")}
            confirmLabel={t("cancel")}
            onConfirm={() => act("cancelled", code)}
          />
        </div>
      )}
    </div>
  );
}

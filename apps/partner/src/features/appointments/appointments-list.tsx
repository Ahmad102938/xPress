"use client";

import { useState } from "react";
import { CalendarCheck, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { setAppointmentStatus } from "./actions";
import type { PartnerAppointment } from "./data";

type Code = "patient_request" | "doctor_unavailable" | "clinic_closed" | "other";

/**
 * C7a (docs/specs/clinic-c7a-at-clinic-booking.md §4): the next 7 days of appointments, by day: time, patient
 * name and phone, doctor or clinic, status; Arrived, Completed, No-show, Cancel (reason code). No health data.
 */
export function AppointmentsList({
  workspaceId,
  side,
  items,
}: {
  workspaceId: string;
  side: "clinic" | "doctor";
  items: PartnerAppointment[];
}) {
  const t = useTranslations("portal.appointments");
  const tErr = useTranslations("portal.shop.errors");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useFeedback();
  const [codes, setCodes] = useState<Record<string, Code>>({});
  const time = (iso: string) =>
    format.dateTime(new Date(iso), {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    });
  const day = (iso: string) =>
    format.dateTime(new Date(iso), {
      weekday: "long",
      day: "numeric",
      month: "short",
      timeZone: "Asia/Kolkata",
    });
  const [now] = useState(() => Date.now());
  const act = async (
    a: PartnerAppointment,
    status: "checked_in" | "completed" | "no_show" | "cancelled",
    code: Code | null,
  ) => {
    const r = await setAppointmentStatus(side, { workspaceId, id: a.id, status, code });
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
  const groups = new Map<string, PartnerAppointment[]>();
  for (const a of items) groups.set(day(a.startsAt), [...(groups.get(day(a.startsAt)) ?? []), a]);
  const cancelCodes: Code[] =
    side === "clinic"
      ? ["doctor_unavailable", "clinic_closed", "patient_request", "other"]
      : ["doctor_unavailable", "other"];

  if (items.length === 0)
    return (
      <Card title={t("title")} icon={CalendarCheck}>
        <p className="px-4 pb-5 text-body sm:px-5">{t("empty")}</p>
      </Card>
    );
  return (
    <div className="grid gap-5">
      {[...groups.entries()].map(([label, rows]) => (
        <Card key={label} title={label} icon={CalendarCheck}>
          <ul className="divide-y divide-line px-4 pb-3 sm:px-5">
            {rows.map((a) => {
              const started = new Date(a.startsAt).getTime() <= now;
              const near = new Date(a.startsAt).getTime() - now <= 60 * 60_000;
              return (
                <li key={a.id} className="grid gap-1.5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-ink">{time(a.startsAt)}</p>
                    <p className="font-semibold text-ink">{a.patientName}</p>
                    <span className="rounded-full bg-tint-blue-soft px-2 py-0.5 text-xs font-semibold text-deep-blue">
                      {t(`status.${a.status}`)}
                    </span>
                  </div>
                  <p className="text-sm text-body">
                    {[
                      a.patientPhone,
                      side === "clinic" ? a.doctorName : a.clinicName,
                      t("ref", { reference: a.reference }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {a.needsAttention && (
                    <p className="flex items-center gap-1.5 text-sm text-ink">
                      <TriangleAlert aria-hidden="true" className="size-4 text-warning" />
                      {t("needsAttention")}
                    </p>
                  )}
                  {a.status === "cancelled" && a.cancelCode && (
                    <p className="text-sm text-body">{t(`codes.${a.cancelCode}` as never)}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {a.status === "confirmed" && near && !started && (
                      <button
                        type="button"
                        className={buttonClass.primary}
                        onClick={() => void act(a, "checked_in", null)}
                      >
                        {t("arrived")}
                        <span className="sr-only">: {a.patientName}</span>
                      </button>
                    )}
                    {a.status === "confirmed" && started && (
                      <>
                        <button
                          type="button"
                          className={buttonClass.primary}
                          onClick={() => void act(a, "checked_in", null)}
                        >
                          {t("arrived")}
                          <span className="sr-only">: {a.patientName}</span>
                        </button>
                        <button
                          type="button"
                          className={buttonClass.outline}
                          onClick={() => void act(a, "no_show", null)}
                        >
                          {t("noShow")}
                          <span className="sr-only">: {a.patientName}</span>
                        </button>
                      </>
                    )}
                    {(a.status === "checked_in" || (a.status === "confirmed" && started)) && (
                      <button
                        type="button"
                        className={buttonClass.outline}
                        onClick={() => void act(a, "completed", null)}
                      >
                        {t("completed")}
                        <span className="sr-only">: {a.patientName}</span>
                      </button>
                    )}
                    {a.status === "confirmed" && !started && (
                      <ConfirmDialog
                        trigger={
                          <button type="button" className={buttonClass.outline}>
                            {t("cancel")}
                            <span className="sr-only">: {a.patientName}</span>
                          </button>
                        }
                        title={t("cancelTitle")}
                        description={t("cancelBody")}
                        confirmLabel={t("cancel")}
                        onConfirm={() => act(a, "cancelled", codes[a.id] ?? cancelCodes[0]!)}
                      />
                    )}
                    {a.status === "confirmed" && !started && (
                      <label className="flex items-center gap-2 text-sm text-ink">
                        {t("reasonLabel")}
                        <select
                          className="min-h-11 rounded-md border border-line px-2"
                          value={codes[a.id] ?? cancelCodes[0]}
                          onChange={(e) => setCodes({ ...codes, [a.id]: e.target.value as Code })}
                        >
                          {cancelCodes.map((c) => (
                            <option key={c} value={c}>
                              {t(`codes.${c}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
}

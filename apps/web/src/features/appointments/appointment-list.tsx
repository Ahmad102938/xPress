"use client";

import { useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
} from "@acurexpress/ui";
import { Link, useRouter } from "@/i18n/navigation";
import { cancelAppointment } from "./actions";
import type { PatientAppointment } from "./data";

/** C7a: the account's appointments with Cancel (up to the clinic's notice). */
export function AppointmentList({ items }: { items: PatientAppointment[] }) {
  const t = useTranslations("appointments");
  const format = useFormatter();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    });
  const rupees = (p: number) =>
    format.number(p / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  return (
    <ul className="grid gap-3">
      {items.map((a) => (
        <li key={a.id} className="panel grid gap-1.5 border border-line p-4">
          <p className="font-bold text-ink">{when(a.startsAt)}</p>
          <p className="text-ink">
            {a.doctor.name}
            {a.doctor.speciality ? ` · ${a.doctor.speciality}` : ""}
          </p>
          <p className="text-sm text-body">
            {a.clinic.name}
            {a.clinic.address ? `, ${a.clinic.address}` : ""}
          </p>
          <p className="text-sm text-body">
            {t("for", { name: a.patientName })} · {t("feePayAtClinic", { fee: rupees(a.feePaise) })}{" "}
            · {t("ref", { reference: a.reference })}
          </p>
          <p className="text-sm font-semibold text-ink">
            {a.cancelCode === "rescheduled" ? t("movedStatus") : t(`status.${a.status}`)}
          </p>
          {a.canReschedule && (
            <Link
              href={`/book/${a.clinic.reference}/${a.doctor.reference}?change=${a.id}`}
              className="inline-flex min-h-11 items-center self-start font-semibold text-brand-blue underline-offset-4 hover:underline"
            >
              {t("changeTime")}
              <span className="sr-only">: {when(a.startsAt)}</span>
            </Link>
          )}
          {a.canCancel && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="outline" className="min-h-11 self-start">
                  {t("cancel")}
                  <span className="sr-only">: {when(a.startsAt)}</span>
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogTitle>{t("cancelTitle")}</AlertDialogTitle>
                <AlertDialogDescription>{t("cancelBody")}</AlertDialogDescription>
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
                  <AlertDialogAction
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await cancelAppointment({ id: a.id });
                        if (!r.ok)
                          return setError({
                            id: a.id,
                            message: t.has(`errors.${r.error}` as never)
                              ? t(`errors.${r.error}` as never)
                              : t("errors.unavailable"),
                          });
                        setError(null);
                        router.refresh();
                      })
                    }
                  >
                    {t("cancelConfirm")}
                  </AlertDialogAction>
                </div>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {error?.id === a.id && (
            <p role="alert" className="text-sm font-semibold text-error">
              {error.message}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

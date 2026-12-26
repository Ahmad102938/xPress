"use client";

import { useMemo, useState, useTransition } from "react";
import { CalendarCheck } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { bookAppointment, rescheduleAppointment } from "./actions";

/** C7a: choose who, which day and which time; review; confirm. Pay at the clinic. */
export function BookingForm({
  clinic,
  doctor,
  feePaise,
  cancelNoticeMinutes,
  slots,
  profiles,
  change,
}: {
  clinic: { reference: string; name: string };
  doctor: { reference: string; name: string };
  feePaise: number;
  cancelNoticeMinutes: number;
  slots: { startsAt: string; endsAt: string }[];
  profiles: { id: string; name: string; isSelf: boolean }[];
  /** C7b-1: moving an existing visit (the person is fixed). */
  change?: { id: string; patientName: string };
}) {
  const t = useTranslations("booking");
  const format = useFormatter();
  const [profileId, setProfileId] = useState(
    profiles.find((p) => p.isSelf)?.id ?? profiles[0]?.id ?? "",
  );
  const days = useMemo(() => {
    const map = new Map<string, { startsAt: string; endsAt: string }[]>();
    for (const s of slots) {
      const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
        new Date(s.startsAt),
      );
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return [...map.entries()];
  }, [slots]);
  const [day, setDay] = useState(days[0]?.[0] ?? "");
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const rupees = format.number(feePaise / 100, {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  });
  const time = (iso: string) =>
    format.dateTime(new Date(iso), {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    });
  const dayLabel = (key: string) =>
    format.dateTime(new Date(`${key}T12:00:00+05:30`), {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "Asia/Kolkata",
    });

  if (done)
    return (
      <div role="status" className="panel flex flex-col items-start gap-3 border border-line p-6">
        <CalendarCheck aria-hidden="true" className="size-8 text-brand-blue" />
        <p className="text-lg font-bold text-ink">{change ? t("moved") : t("booked")}</p>
        <p className="text-body">{t("bookedBody", { reference: done, fee: rupees })}</p>
        <Button asChild>
          <Link href="/appointments">{t("seeAppointments")}</Link>
        </Button>
      </div>
    );
  if (days.length === 0)
    return <p className="panel border border-line p-6 text-body">{t("noTimes")}</p>;

  const confirm = () =>
    start(async () => {
      if (!startsAt || (!change && !profileId)) return setError(t("errors.choose"));
      const r = change
        ? await rescheduleAppointment({ id: change.id, startsAt, expectedFeePaise: feePaise })
        : await bookAppointment({
            profileId,
            clinicReference: clinic.reference,
            doctorReference: doctor.reference,
            startsAt,
            expectedFeePaise: feePaise,
          });
      if (!r.ok)
        return setError(
          t.has(`errors.${r.error}` as never)
            ? t(`errors.${r.error}` as never)
            : t("errors.unavailable"),
        );
      setError(null);
      setDone(r.reference);
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="grid gap-6">
        {change ? (
          <p className="panel border border-line p-4 text-ink">
            {t("changeFor", { name: change.patientName })}
          </p>
        ) : (
          <fieldset className="panel grid gap-2 border border-line p-4">
            <legend className="px-1 font-bold text-ink">{t("who")}</legend>
            {profiles.map((p) => (
              <label key={p.id} className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  name="profile"
                  value={p.id}
                  checked={profileId === p.id}
                  onChange={() => setProfileId(p.id)}
                />
                <span className="text-ink">
                  {p.isSelf ? t("myself", { name: p.name }) : p.name}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <fieldset className="panel grid gap-3 border border-line p-4">
          <legend className="px-1 font-bold text-ink">{t("when")}</legend>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("days")}>
            {days.map(([key]) => (
              <button
                key={key}
                type="button"
                aria-pressed={day === key}
                onClick={() => {
                  setDay(key);
                  setStartsAt(null);
                }}
                className={cn(
                  "min-h-11 rounded-md border px-3 font-semibold",
                  day === key
                    ? "border-brand-blue bg-tint-blue text-deep-blue"
                    : "border-line text-ink",
                )}
              >
                {dayLabel(key)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {(days.find(([key]) => key === day)?.[1] ?? []).map((s) => (
              <label
                key={s.startsAt}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center rounded-md border px-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-blue",
                  startsAt === s.startsAt
                    ? "border-brand-blue bg-tint-blue text-deep-blue"
                    : "border-line text-ink",
                )}
              >
                <input
                  type="radio"
                  name="time"
                  className="sr-only"
                  value={s.startsAt}
                  checked={startsAt === s.startsAt}
                  onChange={() => setStartsAt(s.startsAt)}
                />
                {time(s.startsAt)}
              </label>
            ))}
          </div>
          <p className="text-sm text-body">{t("ist")}</p>
        </fieldset>
      </div>
      <aside
        aria-labelledby="review-title"
        className="panel grid content-start gap-2 border border-line p-4"
      >
        <h2 id="review-title" className="font-bold text-ink">
          {t("review")}
        </h2>
        <dl className="grid gap-1 text-sm">
          <div>
            <dt className="text-body">{t("doctor")}</dt>
            <dd className="text-ink">{doctor.name}</dd>
          </div>
          <div>
            <dt className="text-body">{t("clinic")}</dt>
            <dd className="text-ink">{clinic.name}</dd>
          </div>
          <div>
            <dt className="text-body">{t("time")}</dt>
            <dd className="text-ink">
              {startsAt ? `${dayLabel(day)}, ${time(startsAt)}` : t("notChosen")}
            </dd>
          </div>
          <div>
            <dt className="text-body">{t("fee")}</dt>
            <dd className="font-semibold text-ink">{rupees}</dd>
          </div>
        </dl>
        <p className="text-sm text-ink">{t("payAtClinic")}</p>
        <p className="text-sm text-body">
          {t("cancelRule", { hours: Math.round(cancelNoticeMinutes / 60) })}
        </p>
        {error && (
          <p role="alert" className="text-sm font-semibold text-error">
            {error}
          </p>
        )}
        <Button
          type="button"
          onClick={confirm}
          disabled={pending || !startsAt}
          className="min-h-11"
        >
          {pending ? t("booking") : change ? t("confirmChange") : t("confirm")}
        </Button>
      </aside>
    </div>
  );
}

"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { todayIso } from "@/features/portal-shell/format";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { hoursProblem } from "@/features/portal-shell/ui/hours";
import { time12 } from "@/features/portal-shell/ui/time";
import { WeekdayHoursEditor } from "@/features/portal-shell/ui/weekday-hours-editor";
import { seedToWeek, weekToSeed } from "@/portal/data/translate-shop";
import type { WeekdayHours } from "@/portal/data";
import type { TimingResult } from "./actions";
import type { ScheduleVersion, Week } from "./data";

/** C5a: shared pieces for the doctor and clinic timings pages (read-only week, editor, error wording). */

export function WeekSummary({ week }: { week: Week }) {
  const t = useTranslations("portal.hours");
  const tt = useTranslations("portal.timings");
  const days = ["1", "2", "3", "4", "5", "6", "7"].filter((d) => (week[d] ?? []).length > 0);
  if (days.length === 0) return <p className="text-sm text-body">{tt("noTimings")}</p>;
  return (
    <dl className="grid gap-1 text-sm">
      {days.map((d) => (
        <div key={d} className="flex flex-wrap gap-x-2">
          <dt className="w-28 font-semibold text-ink">{t(`days.${Number(d) - 1}` as never)}</dt>
          <dd className="text-ink">
            {(week[d] ?? []).map(([a, b]) => `${time12(a)} – ${time12(b)}`).join(", ")}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function VersionBlock({
  label,
  version,
  children,
}: {
  label: string;
  version: ScheduleVersion;
  children?: React.ReactNode;
}) {
  const tt = useTranslations("portal.timings");
  const format = useFormatter();
  return (
    <div className="grid gap-2 rounded-xl p-3 ring-1 ring-line">
      <p className="text-sm font-semibold text-ink">
        {label}{" "}
        <span className="font-normal text-body">
          {tt("fromDate", {
            date: format.dateTime(new Date(version.effectiveFrom), { dateStyle: "medium" }),
          })}{" "}
          · {tt("slot", { minutes: version.slotMinutes })}
        </span>
      </p>
      <WeekSummary week={version.week} />
      {children}
    </div>
  );
}

/** Turns an action result into one sentence, naming the other place of an overlap when known. */
export function useTimingMessage() {
  const tt = useTranslations("portal.timings");
  const tH = useTranslations("portal.hours");
  const tErr = useTranslations("portal.shop.errors");
  return (r: Extract<TimingResult, { ok: false }>): string => {
    if (r.error === "schedule_overlap") {
      if (r.detail === "online") return tt("overlapOnline");
      if (r.detail && r.detail !== "other_place")
        return tt("overlapClinic", { reference: r.detail });
      return tt("overlapElsewhere");
    }
    if (r.error === "outside_clinic_hours" && r.detail && /^[1-7]$/.test(r.detail))
      return tt("outsideHoursDay", { day: tH(`days.${Number(r.detail) - 1}` as never) });
    if (r.error === "invalid_field")
      return tt(
        `invalid.${r.field === "week" || r.field === "slot_minutes" || r.field === "effective_from" ? r.field : "other"}`,
      );
    return tErr.has(r.error as never) ? tErr(r.error as never) : tErr("unavailable");
  };
}

export function useTimingDone() {
  const tt = useTranslations("portal.timings");
  const router = useRouter();
  const { toast } = useFeedback();
  const message = useTimingMessage();
  return (r: TimingResult, success: string): boolean => {
    if (!r.ok) {
      toast({ variant: "error", title: tt("errorTitle"), description: message(r) });
      return false;
    }
    toast({ variant: "success", title: success });
    router.refresh();
    return true;
  };
}

const SLOT_OPTIONS = [10, 15, 20, 30, 45, 60];

/** Week editor with slot length and start date; `onSend` receives the database week format. */
export function WeekForm({
  idBase,
  initial,
  slotMinutes,
  maxIntervals,
  leadDays,
  sendLabel,
  onSend,
  onCancel,
}: {
  idBase: string;
  initial: Week | null;
  slotMinutes: number;
  maxIntervals: number;
  leadDays: number;
  sendLabel: string;
  onSend: (v: { week: Week; slotMinutes: number; effectiveFrom: string }) => Promise<boolean>;
  onCancel: () => void;
}) {
  const tt = useTranslations("portal.timings");
  const today = todayIso();
  const [days, setDays] = useState<WeekdayHours[]>(() => weekToSeed(initial));
  const [slot, setSlot] = useState(slotMinutes);
  const [from, setFrom] = useState(today);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const max = new Date(Date.parse(`${today}T00:00:00Z`) + leadDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    if (days.some((d) => hoursProblem(d, { maxIntervals }))) return;
    if (from < today || from > max) return;
    setBusy(true);
    try {
      await onSend({ week: seedToWeek(days), slotMinutes: slot, effectiveFrom: from });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <WeekdayHoursEditor
        value={days}
        onChange={setDays}
        showErrors={showErrors}
        idBase={idBase}
        maxIntervals={maxIntervals}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tt("slotLabel")} hint={tt("slotHint")}>
          {({ id, describedBy }) => (
            <select
              id={id}
              className={inputClass}
              value={slot}
              aria-describedby={describedBy}
              onChange={(e) => setSlot(Number(e.target.value))}
            >
              {SLOT_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {tt("slot", { minutes: m })}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={tt("fromLabel")}
          hint={tt("fromHint", { days: leadDays })}
          error={showErrors && (from < today || from > max) ? tt("invalid.effective_from") : null}
        >
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              type="date"
              className={inputClass}
              min={today}
              max={max}
              value={from}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setFrom(e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={busy}>
          {busy ? tt("saving") : sendLabel}
        </button>
        <button type="button" className={buttonClass.outline} onClick={onCancel}>
          {tt("cancel")}
        </button>
      </div>
    </form>
  );
}

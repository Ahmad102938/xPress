"use client";

import { useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { useBookingOpen } from "@/features/booking/open-context";
import { todayIso } from "@/features/portal-shell/format";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { Field, Switch, inputClass } from "@/features/portal-shell/ui/fields";
import { loadSlotPreview, setFee, setVisits } from "./actions";
import type { SlotPreview } from "./data";
import { useTimingDone } from "./week-parts";

/** C5b (docs/specs/clinic-c5b-fees-modes-slots.md §4, §6): fee field, visit switch and slot preview. */

export function useRupees() {
  const format = useFormatter();
  return (paise: number) =>
    format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
}

export function FeeField({
  workspaceId,
  linkId,
  feePaise,
  outside,
  limits,
}: {
  workspaceId: string;
  linkId: string | null;
  feePaise: number | null;
  outside: boolean;
  limits: { min: number; max: number };
}) {
  const tt = useTranslations("portal.timings");
  const open = useBookingOpen();
  const rupees = useRupees();
  const done = useTimingDone();
  const [value, setValue] = useState(feePaise === null ? "" : String(feePaise / 100));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(value.trim());
    if (!/^\d+$/.test(value.trim()) || n * 100 < limits.min || n * 100 > limits.max)
      return setError(tt("feeInvalid", { min: rupees(limits.min), max: rupees(limits.max) }));
    setError(null);
    setBusy(true);
    try {
      done(await setFee({ workspaceId, linkId, amountRupees: n }), tt("feeSaved"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form noValidate onSubmit={save} className="grid gap-2 sm:flex sm:items-end sm:gap-3">
      <div className="min-w-0 sm:w-48">
        <Field
          label={tt("feeLabel")}
          hint={tt(open ? "feeHintOpen" : "feeHint", {
            min: rupees(limits.min),
            max: rupees(limits.max),
          })}
          error={error ?? (outside ? tt(open ? "feeOutsideOpen" : "feeOutside") : null)}
        >
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              inputMode="numeric"
              className={inputClass}
              value={value}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
      </div>
      <button type="submit" className={buttonClass.outline} disabled={busy}>
        {tt("saveFee")}
      </button>
    </form>
  );
}

export function VisitsSwitch({
  workspaceId,
  linkId,
  off,
  doctorName,
}: {
  workspaceId: string;
  linkId: string;
  off: boolean;
  doctorName: string;
}) {
  const tt = useTranslations("portal.timings");
  const done = useTimingDone();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Switch
        checked={!off}
        disabled={pending}
        label={tt("visitsLabel", { name: doctorName })}
        onChange={(on: boolean) =>
          start(async () => {
            done(
              await setVisits({ workspaceId, linkId, off: !on }),
              on ? tt("visitsOn") : tt("visitsOff"),
            );
          })
        }
      />
      <span className="text-sm text-ink">{off ? tt("visitsAreOff") : tt("visitsAreOn")}</span>
    </div>
  );
}

export function SlotPreviewPanel({
  workspaceId,
  linkId,
  side,
}: {
  workspaceId: string;
  linkId: string | null;
  side: "doctor" | "clinic";
}) {
  const tt = useTranslations("portal.timings");
  const open = useBookingOpen();
  const format = useFormatter();
  const [preview, setPreview] = useState<SlotPreview | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const load = () =>
    start(async () => {
      const r = await loadSlotPreview({ workspaceId, linkId, side, from: todayIso(), days: 7 });
      if (!r.ok) return setError(true);
      setError(false);
      setPreview(r.preview);
    });
  const byDay = new Map<string, string[]>();
  for (const s of preview?.slots ?? []) {
    const d = new Date(s.startsAt);
    const day = format.dateTime(d, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "Asia/Kolkata",
    });
    const time = format.dateTime(d, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    });
    byDay.set(day, [...(byDay.get(day) ?? []), time]);
  }
  return (
    <div className="grid gap-2">
      <button type="button" className={buttonClass.secondary} onClick={load} disabled={pending}>
        {pending ? tt("loadingSlots") : tt("previewSlots")}
      </button>
      {error && (
        <p role="alert" className="text-sm font-semibold text-error">
          {tt("slotsError")}
        </p>
      )}
      {preview && (
        <div aria-live="polite" className="grid gap-1 text-sm">
          {preview.unavailable ? (
            <p className="text-ink">{tt(`unavailable.${preview.unavailable}`)}</p>
          ) : byDay.size === 0 ? (
            <p className="text-ink">{tt("noSlots")}</p>
          ) : (
            <>
              <p className="text-body">{tt(open ? "slotsIntroOpen" : "slotsIntro")}</p>
              <dl className="grid gap-1">
                {[...byDay.entries()].map(([day, times]) => (
                  <div key={day} className="flex flex-wrap gap-x-2">
                    <dt className="w-28 font-semibold text-ink">{day}</dt>
                    <dd className="text-ink">{times.join(", ")}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>
      )}
    </div>
  );
}

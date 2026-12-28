"use client";

import { useState } from "react";
import { Building2, CalendarOff, Plus, Trash2, Video } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { AvailabilityVM } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";
import { hoursProblem } from "@/features/portal-shell/ui/hours";
import { time12 } from "@/features/portal-shell/ui/time";
import { WeekdayHoursEditor } from "@/features/portal-shell/ui/weekday-hours-editor";
import { ConflictWarning } from "@/features/clinic/conflict-warning";

/** Doctor availability per context (online and each linked clinic) and leave (brief §10 Doctor). */
export function AvailabilityForm({ vm }: { vm: AvailabilityVM }) {
  const t = useTranslations("portal.doctor.availability");
  const tH = useTranslations("portal.hours");
  const tl = f.loose(tH);
  const format = useFormatter();
  const validate = (v: AvailabilityVM): FormError[] => {
    const out: FormError[] = [];
    for (const c of v.contexts) {
      if (!Number.isInteger(c.slotMinutes) || c.slotMinutes < 5 || c.slotMinutes > 120)
        out.push({ field: `slot-${c.id}`, message: `${c.name}: ${t("slotInvalid")}` });
      for (const d of c.weekly) {
        const p = hoursProblem(d);
        if (p)
          out.push({
            field: `${c.id}-${d.day}`,
            message: `${c.name} · ${tH("dayError", { day: tl(`days.${d.day}`), problem: tH(`problems.${p}`) })}`,
          });
      }
    }
    return out;
  };
  const form = usePortalForm<AvailabilityVM>(vm, validate);
  const v = form.values;
  const [leave, setLeave] = useState({ from: "", to: "", note: "" });
  const [leaveError, setLeaveError] = useState(false);
  const setCtx = (id: string, patch: Partial<AvailabilityVM["contexts"][number]>) =>
    form.update({ contexts: v.contexts.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  return (
    <PortalForm id="availability" form={form}>
      <p className="mt-3 text-sm text-body md:mt-4">{tH("ist")}</p>
      <div className="mt-2">
        <ConflictWarning title={t("conflictTitle")} body={t("overlapNote")} />
        {v.conflicts.map((c, i) => (
          <ConflictWarning
            key={i}
            title={t("conflictTitle")}
            body={t("conflict", {
              day: tl(`days.${c.day}`),
              from: time12(c.from),
              to: time12(c.to),
              contexts: c.contexts.join(" + "),
            })}
          />
        ))}
      </div>
      <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5">
        {v.contexts.map((c) => (
          <Card key={c.id} title={c.name} icon={c.id === "online" ? Video : Building2}>
            <div className="mb-3 grid gap-4 sm:grid-cols-2 md:mb-4">
              <Field label={t("slot")} error={form.errorFor(`slot-${c.id}`)}>
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="number"
                    min={5}
                    max={120}
                    step={5}
                    inputMode="numeric"
                    className={cn(inputClass, "w-32")}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    value={Number.isNaN(c.slotMinutes) ? "" : c.slotMinutes}
                    onChange={(e) =>
                      setCtx(c.id, {
                        slotMinutes: e.target.value === "" ? Number.NaN : Number(e.target.value),
                      })
                    }
                  />
                )}
              </Field>
              <Field label={t("capacity")}>
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={1}
                    max={20}
                    inputMode="numeric"
                    className={cn(inputClass, "w-32")}
                    value={c.capacity}
                    onChange={(e) =>
                      setCtx(c.id, { capacity: Math.max(1, Number(e.target.value) || 1) })
                    }
                  />
                )}
              </Field>
            </div>
            <WeekdayHoursEditor
              value={c.weekly}
              onChange={(weekly) => setCtx(c.id, { weekly })}
              showErrors={form.submitted}
              idBase={`av-${c.id}`}
            />
          </Card>
        ))}

        <Card id="leave" title={t("leaveTitle")} icon={CalendarOff}>
          {v.leave.length === 0 ? (
            <p className="text-body">{t("noLeave")}</p>
          ) : (
            <ul className="grid gap-2">
              {v.leave.map((l) => (
                <li
                  key={l.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl bg-page px-3 py-2"
                >
                  <span className="min-w-0 flex-1 text-sm text-ink">
                    {f.date(format, l.from)} – {f.date(format, l.to)}{" "}
                    {l.note && <span className="text-body">· {l.note}</span>}
                  </span>
                  <button
                    type="button"
                    aria-label={t("removeLeave", {
                      from: f.date(format, l.from),
                      to: f.date(format, l.to),
                    })}
                    onClick={() => form.update({ leave: v.leave.filter((x) => x.id !== l.id) })}
                    className="inline-flex size-11 items-center justify-center rounded-xl text-[#a1121a] hover:bg-[#fdecec] focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                  >
                    <Trash2 aria-hidden="true" className="size-5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <fieldset className="mt-3 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-[auto_auto_minmax(0,1fr)_auto] sm:items-end md:mt-4">
            <legend className="px-1 text-sm font-semibold text-ink">{t("addLeave")}</legend>
            <Field label={t("leaveFrom")} error={leaveError ? t("leaveDates") : null}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  type="date"
                  className={inputClass}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  value={leave.from}
                  onChange={(e) => setLeave({ ...leave, from: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("leaveTo")}>
              {({ id }) => (
                <input
                  id={id}
                  type="date"
                  className={inputClass}
                  value={leave.to}
                  onChange={(e) => setLeave({ ...leave, to: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("leaveNote")}>
              {({ id }) => (
                <input
                  id={id}
                  className={inputClass}
                  maxLength={60}
                  value={leave.note}
                  onChange={(e) => setLeave({ ...leave, note: e.target.value })}
                />
              )}
            </Field>
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={() => {
                if (!leave.from || !leave.to || leave.to < leave.from) {
                  setLeaveError(true);
                  return;
                }
                setLeaveError(false);
                form.update({
                  leave: [...v.leave, { id: `lv-${leave.from}-${leave.to}`, ...leave }],
                });
                setLeave({ from: "", to: "", note: "" });
              }}
            >
              <Plus aria-hidden="true" className="size-4" />
              {t("addLeave")}
            </button>
          </fieldset>
        </Card>
      </div>
    </PortalForm>
  );
}

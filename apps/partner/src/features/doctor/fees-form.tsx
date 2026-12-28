"use client";

import { Building2, IndianRupee, MessageSquareLock, Phone, RefreshCcw, Video } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { FeesVM } from "@/portal/data";
import { Card } from "@/features/portal-shell/ui/card";
import { Field, inputClass, Switch } from "@/features/portal-shell/ui/fields";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";

const ICON = { video: Video, audio: Phone, message: MessageSquareLock } as const;
const feeOk = (n: number | null) => n === null || (Number.isFinite(n) && n >= 0 && n <= 100000);

/** Fees and modes (brief §10 Doctor › Fees). No rates, charges or tax claims (D9). */
export function FeesForm({ vm }: { vm: FeesVM }) {
  const t = useTranslations("portal.doctor.fees");
  const tModes = useTranslations("portal.consultModes");
  const validate = (v: FeesVM): FormError[] => {
    const out: FormError[] = [];
    for (const m of v.modes) {
      if (!m.enabled) continue;
      if (m.fee === null || !feeOk(m.fee))
        out.push({ field: `fee-${m.mode}`, message: `${tModes(m.mode)}: ${t("feeInvalid")}` });
      if (m.durationMinutes === null || m.durationMinutes < 5 || m.durationMinutes > 120)
        out.push({ field: `dur-${m.mode}`, message: `${tModes(m.mode)}: ${t("durationInvalid")}` });
    }
    if (!feeOk(v.followUp.fee)) out.push({ field: "followUpFee", message: t("feeInvalid") });
    for (const c of v.clinicFees)
      if (!feeOk(c.fee))
        out.push({ field: `clinic-${c.clinicId}`, message: `${c.clinicName}: ${t("feeInvalid")}` });
    return out;
  };
  const form = usePortalForm<FeesVM>(vm, validate);
  const v = form.values;
  const num = (s: string) => (s === "" ? null : Number(s));
  return (
    <PortalForm id="fees" form={form}>
      <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5">
        <div className="grid gap-4 md:grid-cols-3">
          {v.modes.map((m) => {
            const Icon = ICON[m.mode];
            const set = (patch: Partial<typeof m>) =>
              form.update({
                modes: v.modes.map((x) => (x.mode === m.mode ? { ...x, ...patch } : x)),
              });
            return (
              <section
                key={m.mode}
                aria-labelledby={`mode-${m.mode}`}
                className={cn("panel p-4 md:p-5", m.enabled ? "bg-panel" : "bg-page")}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2
                    id={`mode-${m.mode}`}
                    className="flex items-center gap-2 text-base font-semibold text-ink"
                  >
                    <Icon aria-hidden="true" className="size-5 text-brand-blue" />
                    {tModes(m.mode)}
                  </h2>
                  <Switch
                    checked={m.enabled}
                    onChange={(enabled) => set({ enabled })}
                    labelledBy={`mode-${m.mode}`}
                  />
                </div>
                {m.enabled && (
                  <div className="mt-3 grid gap-4 md:mt-4">
                    <Field label={t("fee")} error={form.errorFor(`fee-${m.mode}`)}>
                      {({ id, describedBy, invalid }) => (
                        <input
                          id={id}
                          type="number"
                          min={0}
                          inputMode="numeric"
                          className={inputClass}
                          aria-invalid={invalid || undefined}
                          aria-describedby={describedBy}
                          value={m.fee ?? ""}
                          onChange={(e) => set({ fee: num(e.target.value) })}
                        />
                      )}
                    </Field>
                    <Field label={t("duration")} error={form.errorFor(`dur-${m.mode}`)}>
                      {({ id, describedBy, invalid }) => (
                        <input
                          id={id}
                          type="number"
                          min={5}
                          max={120}
                          step={5}
                          inputMode="numeric"
                          className={inputClass}
                          aria-invalid={invalid || undefined}
                          aria-describedby={describedBy}
                          value={m.durationMinutes ?? ""}
                          onChange={(e) => set({ durationMinutes: num(e.target.value) })}
                        />
                      )}
                    </Field>
                  </div>
                )}
              </section>
            );
          })}
        </div>
        <Card id="follow-up" title={t("followUpTitle")} icon={RefreshCcw}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("followUpDays")}>
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  min={0}
                  max={30}
                  inputMode="numeric"
                  className={inputClass}
                  value={v.followUp.days ?? ""}
                  onChange={(e) =>
                    form.update({ followUp: { ...v.followUp, days: num(e.target.value) } })
                  }
                />
              )}
            </Field>
            <Field label={t("followUpFee")} error={form.errorFor("followUpFee")}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className={inputClass}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  value={v.followUp.fee ?? ""}
                  onChange={(e) =>
                    form.update({ followUp: { ...v.followUp, fee: num(e.target.value) } })
                  }
                />
              )}
            </Field>
          </div>
        </Card>
        {v.clinicFees.length > 0 && (
          <Card title={t("clinicFeesTitle")} icon={Building2}>
            <div className="grid gap-4 sm:grid-cols-2">
              {v.clinicFees.map((c) => (
                <Field
                  key={c.clinicId}
                  label={t("clinicFee", { clinic: c.clinicName })}
                  error={form.errorFor(`clinic-${c.clinicId}`)}
                >
                  {({ id, describedBy, invalid }) => (
                    <input
                      id={id}
                      type="number"
                      min={0}
                      inputMode="numeric"
                      className={inputClass}
                      aria-invalid={invalid || undefined}
                      aria-describedby={describedBy}
                      value={c.fee ?? ""}
                      onChange={(e) =>
                        form.update({
                          clinicFees: v.clinicFees.map((x) =>
                            x.clinicId === c.clinicId ? { ...x, fee: num(e.target.value) } : x,
                          ),
                        })
                      }
                    />
                  )}
                </Field>
              ))}
            </div>
          </Card>
        )}
        <p className="flex items-center gap-2 text-sm text-body">
          <IndianRupee aria-hidden="true" className="size-4" />
          {t("note")}
        </p>
      </div>
    </PortalForm>
  );
}

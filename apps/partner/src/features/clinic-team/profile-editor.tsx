"use client";

import { Accessibility, Building2, ClipboardList } from "lucide-react";
import { useTranslations } from "next-intl";
import { CLINIC_ACCESSIBILITY, CLINIC_FACILITIES } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
import { Card } from "@/features/portal-shell/ui/card";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";
import { saveClinicProfile } from "./actions";
import type { ClinicProfileData } from "./data";

type Values = {
  description: string;
  email: string;
  appointmentInstructions: string;
  facilities: string[];
  accessibility: string[];
};

const MAX = 1000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** C2a §6.7: the clinic's own profile fields (no HCQ review); name, phone and address are read-only. */
export function ClinicProfileEditor({
  workspaceId,
  data,
}: {
  workspaceId: string;
  data: ClinicProfileData;
}) {
  const t = useTranslations("portal.clinicProfile");
  const tUi = useTranslations("portal.ui");
  const validate = (v: Values): FormError[] => {
    const out: FormError[] = [];
    if (v.description.trim().length > MAX)
      out.push({ field: "description", message: t("tooLong", { max: MAX }) });
    if (v.appointmentInstructions.trim().length > MAX)
      out.push({ field: "appointmentInstructions", message: t("tooLong", { max: MAX }) });
    if (v.email.trim() && !EMAIL.test(v.email.trim()))
      out.push({ field: "email", message: t("emailInvalid") });
    return out;
  };
  const form = usePortalForm<Values>(
    {
      description: data.description,
      email: data.email,
      appointmentInstructions: data.appointmentInstructions,
      facilities: data.facilities,
      accessibility: data.accessibility,
    },
    validate,
    {
      onSave: (v) =>
        saveClinicProfile({
          workspaceId,
          description: v.description,
          appointmentInstructions: v.appointmentInstructions,
          email: v.email,
          facilities: v.facilities,
          accessibility: v.accessibility,
        }),
      fieldNames: { appointment_instructions: "appointmentInstructions" },
    },
  );
  const v = form.values;
  const toggle = (key: "facilities" | "accessibility", value: string) =>
    form.update({
      [key]: v[key].includes(value) ? v[key].filter((x) => x !== value) : [...v[key], value],
    } as Partial<Values>);

  return (
    <PortalForm id="clinic-profile" form={form}>
      <div className="grid gap-5">
        <div className="grid content-start gap-5">
          <Card title={t("aboutTitle")} icon={Building2}>
            <div className="grid gap-5 px-4 pb-5 sm:px-5">
              <Field
                label={t("description")}
                hint={t("descriptionHint")}
                optionalLabel={tUi("optional")}
                error={form.errorFor("description")}
                counter={tUi("characters", { count: v.description.length, max: MAX })}
              >
                {({ id, describedBy, invalid }) => (
                  <textarea
                    id={id}
                    rows={4}
                    className={cn(inputClass, "py-3")}
                    value={v.description}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => form.update({ description: e.target.value })}
                  />
                )}
              </Field>
              <Field
                label={t("email")}
                optionalLabel={tUi("optional")}
                error={form.errorFor("email")}
              >
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    className={inputClass}
                    value={v.email}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => form.update({ email: e.target.value })}
                  />
                )}
              </Field>
            </div>
          </Card>
          <Card title={t("instructions")} icon={ClipboardList}>
            <div className="px-4 pb-5 sm:px-5">
              <Field
                label={t("instructions")}
                hint={t("instructionsHint")}
                optionalLabel={tUi("optional")}
                error={form.errorFor("appointmentInstructions")}
                counter={tUi("characters", { count: v.appointmentInstructions.length, max: MAX })}
              >
                {({ id, describedBy, invalid }) => (
                  <textarea
                    id={id}
                    rows={3}
                    className={cn(inputClass, "py-3")}
                    value={v.appointmentInstructions}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => form.update({ appointmentInstructions: e.target.value })}
                  />
                )}
              </Field>
            </div>
          </Card>
          <Card title={t("facilitiesTitle")} icon={Accessibility}>
            <div className="grid gap-5 px-4 pb-5 sm:px-5">
              <Checks
                legend={t("facilitiesTitle")}
                options={CLINIC_FACILITIES}
                label={(k) => t(`facilities.${k}` as never)}
                selected={v.facilities}
                onToggle={(k) => toggle("facilities", k)}
              />
              <Checks
                legend={t("accessibilityTitle")}
                options={CLINIC_ACCESSIBILITY}
                label={(k) => t(`accessibility.${k}` as never)}
                selected={v.accessibility}
                onToggle={(k) => toggle("accessibility", k)}
              />
            </div>
          </Card>
        </div>
      </div>
    </PortalForm>
  );
}

function Checks({
  legend,
  options,
  label,
  selected,
  onToggle,
}: {
  legend: string;
  options: readonly string[];
  label: (key: string) => string;
  selected: string[];
  onToggle: (key: string) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-ink">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((key) => (
          <label
            key={key}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line px-3 text-sm text-ink has-[:checked]:border-brand-blue has-[:checked]:bg-tint-blue-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-blue"
          >
            <input
              type="checkbox"
              className="size-4 accent-brand-blue"
              checked={selected.includes(key)}
              onChange={() => onToggle(key)}
            />
            {label(key)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

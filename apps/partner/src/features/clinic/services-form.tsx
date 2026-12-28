"use client";

import { useState } from "react";
import {
  BriefcaseMedical,
  Building2,
  CalendarX,
  ClipboardList,
  MapPinned,
  Plus,
  Settings2,
  UserCheck,
  Video,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { ClinicServicesVM } from "@/portal/data";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { ToggleCard } from "@/features/portal-shell/ui/choice-cards";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";

/** Clinic services and booking rules (brief §10 Clinic › Services and booking rules). */
export function ClinicServicesForm({ vm }: { vm: ClinicServicesVM }) {
  const t = useTranslations("portal.clinic.services");
  const tModes = useTranslations("portal.modes");
  const tUi = useTranslations("portal.ui");
  const [newSpec, setNewSpec] = useState("");
  const validate = (v: ClinicServicesVM): FormError[] =>
    Number.isInteger(v.cancellation.hoursBefore) &&
    v.cancellation.hoursBefore >= 0 &&
    v.cancellation.hoursBefore <= 72
      ? []
      : [{ field: "hours", message: t("hoursInvalid") }];
  const form = usePortalForm<ClinicServicesVM>(vm, validate);
  const v = form.values;
  return (
    <PortalForm id="clinic-services" form={form}>
      <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-2">
        <Card title={t("servicesTitle")} icon={BriefcaseMedical}>
          <Field label={t("servicesTitle")} hint={t("servicesHint")}>
            {({ id, describedBy }) => (
              <textarea
                id={id}
                rows={4}
                className={cn(inputClass, "py-3")}
                aria-describedby={describedBy}
                value={v.services.join("\n")}
                onChange={(e) => form.update({ services: e.target.value.split("\n") })}
              />
            )}
          </Field>
          <fieldset className="mt-3.5 md:mt-5">
            <legend className="mb-2 text-sm font-semibold text-ink">{t("specialities")}</legend>
            <ul className="flex flex-wrap gap-2">
              {v.specialities.map((s) => (
                <li
                  key={s}
                  className="inline-flex items-center gap-1 rounded-full bg-tint-blue py-1 pr-1 pl-3 text-sm font-semibold text-deep-blue"
                >
                  {s}
                  <button
                    type="button"
                    aria-label={t("removeSpeciality", { name: s })}
                    onClick={() =>
                      form.update({ specialities: v.specialities.filter((x) => x !== s) })
                    }
                    className="inline-flex size-8 items-center justify-center rounded-full hover:bg-[#dbe7ff] focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <label className="min-w-0 flex-1">
                <span className="sr-only">{t("specialityLabel")}</span>
                <input
                  className={inputClass}
                  value={newSpec}
                  placeholder={t("specialityLabel")}
                  maxLength={40}
                  onChange={(e) => setNewSpec(e.target.value)}
                />
              </label>
              <button
                type="button"
                className={buttonClass.secondary}
                onClick={() => {
                  const s = newSpec.trim();
                  if (s && !v.specialities.includes(s))
                    form.update({ specialities: [...v.specialities, s] });
                  setNewSpec("");
                }}
              >
                <Plus aria-hidden="true" className="size-4" />
                {t("addSpeciality")}
              </button>
            </div>
          </fieldset>
        </Card>

        <Card id="modes" title={t("modesTitle")} icon={Settings2}>
          <div className="grid gap-3">
            <ToggleCard
              icon={<Building2 className="size-5" />}
              title={tModes("offline")}
              checked={v.bookingModes.offline}
              onChange={(offline) => form.update({ bookingModes: { ...v.bookingModes, offline } })}
            />
            <ToggleCard
              icon={<Video className="size-5" />}
              title={tModes("online")}
              checked={v.bookingModes.online}
              onChange={(online) => form.update({ bookingModes: { ...v.bookingModes, online } })}
            />
            <ToggleCard
              icon={<UserCheck className="size-5" />}
              title={t("checkIn")}
              description={t("checkInBody")}
              checked={v.usesCheckIn}
              onChange={(usesCheckIn) => form.update({ usesCheckIn })}
            />
          </div>
        </Card>

        <Card title={t("instructions")} icon={ClipboardList}>
          <Field label={t("instructions")}>
            {({ id }) => (
              <textarea
                id={id}
                rows={3}
                maxLength={300}
                className={cn(inputClass, "py-3")}
                value={v.instructions}
                onChange={(e) => form.update({ instructions: e.target.value })}
              />
            )}
          </Field>
        </Card>

        <Card id="cancellation" title={t("cancellationTitle")} icon={CalendarX}>
          <div className="grid gap-4">
            <Field label={t("cancellationText")}>
              {({ id }) => (
                <textarea
                  id={id}
                  rows={3}
                  maxLength={300}
                  className={cn(inputClass, "py-3")}
                  value={v.cancellation.text}
                  onChange={(e) =>
                    form.update({ cancellation: { ...v.cancellation, text: e.target.value } })
                  }
                />
              )}
            </Field>
            <Field label={t("hoursBefore")} error={form.errorFor("hours")}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  type="number"
                  min={0}
                  max={72}
                  inputMode="numeric"
                  className={cn(inputClass, "w-32")}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  value={Number.isNaN(v.cancellation.hoursBefore) ? "" : v.cancellation.hoursBefore}
                  onChange={(e) =>
                    form.update({
                      cancellation: {
                        ...v.cancellation,
                        hoursBefore: e.target.value === "" ? Number.NaN : Number(e.target.value),
                      },
                    })
                  }
                />
              )}
            </Field>
          </div>
        </Card>

        <Card title={t("areas")} icon={MapPinned} className="lg:col-span-2">
          <Field label={t("areas")} hint={t("areasHint")} optionalLabel={tUi("optional")}>
            {({ id, describedBy }) => (
              <input
                id={id}
                className={inputClass}
                aria-describedby={describedBy}
                value={v.areas.join(", ")}
                onChange={(e) =>
                  form.update({ areas: e.target.value.split(",").map((a) => a.trimStart()) })
                }
              />
            )}
          </Field>
        </Card>
      </div>
    </PortalForm>
  );
}

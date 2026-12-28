"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { CLINIC_ACCESSIBILITY, CLINIC_CUSTOM_TAG_MAX, CLINIC_FACILITIES } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ChipsInput } from "@/features/portal-shell/ui/chips-input";
import { ContentGrid } from "@/features/portal-shell/ui/content-grid";
import { LeaveGuard } from "@/features/portal-shell/ui/leave-guard";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";
import { saveClinicProfile } from "./actions";
import type { ClinicProfileData } from "./data";
import { ClinicPreview, type ClinicPreviewFacts } from "./preview";

type Values = {
  description: string;
  email: string;
  appointmentInstructions: string;
  facilities: string[];
  accessibility: string[];
  customFacilities: string[];
  customAccessibility: string[];
};

const MAX = 1000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * C2a §6.7: the clinic's own profile fields (no HCQ review), same validation and save. UI-R2 §7.2: the form (7
 * columns) beside the live preview and the map card (5 columns).
 */
export function ClinicProfileEditor({
  workspaceId,
  data,
  facts,
  map,
  photos = [],
}: {
  workspaceId: string;
  data: ClinicProfileData;
  /** C11: ids of the clinic's visible photos, in order, for the preview. */
  photos?: string[];
  facts: ClinicPreviewFacts;
  /** The C1/L2 map card (a server component), shown under the preview. */
  map?: React.ReactNode;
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
    // C11: count and length only; the database checks the content (claims, phone numbers, links).
    for (const key of ["customFacilities", "customAccessibility"] as const) {
      if (
        v[key].length > CLINIC_CUSTOM_TAG_MAX ||
        v[key].some((x) => x.trim().length < 2 || x.trim().length > 30)
      )
        out.push({ field: key, message: t("custom.invalidLength") });
    }
    return out;
  };
  const form = usePortalForm<Values>(
    {
      description: data.description,
      email: data.email,
      appointmentInstructions: data.appointmentInstructions,
      facilities: data.facilities,
      accessibility: data.accessibility,
      customFacilities: data.customFacilities,
      customAccessibility: data.customAccessibility,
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
          customFacilities: v.customFacilities,
          customAccessibility: v.customAccessibility,
        }),
      fieldNames: {
        appointment_instructions: "appointmentInstructions",
        custom_facilities: "customFacilities",
        custom_accessibility: "customAccessibility",
      },
      fieldMessages: {
        customFacilities: t("custom.refused"),
        customAccessibility: t("custom.refused"),
      },
    },
  );
  const v = form.values;
  const actions = useRef<HTMLDivElement>(null);
  const toggle = (key: "facilities" | "accessibility", value: string) =>
    form.update({
      [key]: v[key].includes(value) ? v[key].filter((x) => x !== value) : [...v[key], value],
    } as Partial<Values>);

  return (
    // The sticky save bar needs room at the end of the page only while there are unsaved changes.
    <div className={cn("grid gap-3.5 md:gap-6", form.dirty && "pb-24 md:pb-20")}>
      <LeaveGuard dirty={form.dirty} />
      <ContentGrid>
        <div className="min-w-0 lg:col-span-7">
          <PortalForm
            id="clinic-profile"
            form={form}
            inlineActions={actions}
            className="flex h-full flex-col gap-4"
          >
            <section
              id="clinic-about"
              aria-labelledby="clinic-about-title"
              className="panel flex flex-1 scroll-mt-24 flex-col bg-panel p-4 md:p-5 xl:p-6"
            >
              <h2 id="clinic-about-title" className="text-lg font-semibold text-ink">
                {t("aboutTitle")}
              </h2>
              <p className="text-sm text-body">{t("aboutIntro")}</p>
              <div className="mt-3 grid gap-3.5 border-t border-line pt-3 md:mt-4 md:gap-5 md:pt-4">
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
                <Checks
                  legend={t("facilitiesTitle")}
                  options={CLINIC_FACILITIES}
                  label={(k) => t(`facilities.${k}` as never)}
                  selected={v.facilities}
                  onToggle={(k) => toggle("facilities", k)}
                />
                <CustomTags
                  label={t("custom.facilitiesLabel")}
                  placeholder={t("custom.placeholder")}
                  values={v.customFacilities}
                  onChange={(next) => form.update({ customFacilities: next })}
                  error={form.errorFor("customFacilities")}
                  removals={data.tagRemovals.filter((r) => r.group === "facilities")}
                />
                <Checks
                  legend={t("accessibilityTitle")}
                  options={CLINIC_ACCESSIBILITY}
                  label={(k) => t(`accessibility.${k}` as never)}
                  selected={v.accessibility}
                  onToggle={(k) => toggle("accessibility", k)}
                />
                <CustomTags
                  label={t("custom.accessibilityLabel")}
                  placeholder={t("custom.placeholderAccessibility")}
                  values={v.customAccessibility}
                  onChange={(next) => form.update({ customAccessibility: next })}
                  error={form.errorFor("customAccessibility")}
                  removals={data.tagRemovals.filter((r) => r.group === "accessibility")}
                />
              </div>
              <div
                ref={actions}
                className="mt-auto flex flex-wrap items-center gap-3 border-t border-line pt-3 max-sm:mt-5 sm:mt-6 md:pt-4"
              >
                {form.dirty ? (
                  <p
                    role="status"
                    className="flex min-w-0 basis-full items-center gap-2 text-sm font-semibold text-ink sm:flex-1 sm:basis-48"
                  >
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full bg-warning"
                    />
                    {tUi("unsaved")}
                  </p>
                ) : (
                  <p className="min-w-0 basis-full text-xs text-body sm:flex-1 sm:basis-48">
                    {t("saveNote")}
                  </p>
                )}
                {/* The buttons stay together; a long note wraps instead of pushing Save onto its own line. */}
                <div className="ml-auto flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    className={buttonClass.ghost}
                    disabled={!form.dirty || form.pending}
                    onClick={form.reset}
                  >
                    {tUi("discard")}
                  </button>
                  <button type="submit" className={buttonClass.primary} disabled={form.pending}>
                    {tUi("save")}
                  </button>
                </div>
              </div>
            </section>
          </PortalForm>
        </div>
        <div className="grid min-w-0 content-start gap-3.5 md:gap-6 lg:col-span-5">
          <ClinicPreview
            workspaceId={workspaceId}
            facts={facts}
            description={v.description}
            facilities={v.facilities}
            accessibility={v.accessibility}
            customFacilities={v.customFacilities}
            customAccessibility={v.customAccessibility}
            photos={photos}
          />
          {map && (
            <div id="clinic-map" className="min-w-0 scroll-mt-24">
              {map}
            </div>
          )}
        </div>
      </ContentGrid>
    </div>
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
      {/* UI-R2 T3: toggle chips. Each is a native checkbox (its tick shows the choice, not colour alone). */}
      <div className="flex flex-wrap gap-2">
        {options.map((key) => (
          <label
            key={key}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm text-ink hover:bg-page has-[:checked]:border-brand-blue has-[:checked]:bg-tint-blue-soft has-[:checked]:font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-blue"
          >
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-brand-blue focus-visible:outline-none"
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

/** C11 §5.3: the clinic's own tags for one group: chips, a visible "3 of 10" counter, HCQ removals with reasons. */
function CustomTags({
  label,
  placeholder,
  values,
  onChange,
  error,
  removals,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (values: string[]) => void;
  error: string | null;
  removals: ClinicProfileData["tagRemovals"];
}) {
  const t = useTranslations("portal.clinicProfile.custom");
  const tUi = useTranslations("portal.ui");
  return (
    <div className="-mt-2 grid gap-2">
      <Field
        label={label}
        hint={t("hint")}
        optionalLabel={tUi("optional")}
        error={error}
        counter={t("count", { count: values.length, max: CLINIC_CUSTOM_TAG_MAX })}
      >
        {({ id, describedBy, invalid }) => (
          <ChipsInput
            id={id}
            values={values}
            onChange={onChange}
            max={CLINIC_CUSTOM_TAG_MAX}
            placeholder={placeholder}
            fullPlaceholder={t("full")}
            removeLabel={(value) => t("remove", { value })}
            describedBy={describedBy}
            invalid={invalid}
          />
        )}
      </Field>
      {removals.length > 0 && (
        <ul className="grid gap-1 text-sm text-body">
          {removals.map((r) => (
            <li key={`${r.tag}-${r.removedAt}`} className="rounded-lg bg-page px-3 py-2">
              {t("removedByHcq", { tag: r.tag, reason: r.reason })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

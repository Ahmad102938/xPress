"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ChipsInput } from "@/features/portal-shell/ui/chips-input";
import { ContentGrid } from "@/features/portal-shell/ui/content-grid";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { LeaveGuard } from "@/features/portal-shell/ui/leave-guard";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";
import { NumberStepper } from "@/features/portal-shell/ui/number-stepper";
import { saveDoctorProfile } from "./actions";
import { CredentialChanges } from "./credential-changes";
import type { DoctorPreviewPlaces, DoctorProfileData } from "./data";
import { ProfilePreview } from "./preview";
import { DoctorStatusStrip } from "./status-cells";

type Values = { biography: string; languages: string[]; yearsExperience: string };
const MAX = 1500;
const MAX_LANGUAGES = 10;
/** D6: suggestions only; any language the server accepts today stays allowed. */
const LANGUAGE_SUGGESTIONS = [
  "Hindi",
  "English",
  "Bengali",
  "Marathi",
  "Telugu",
  "Tamil",
  "Gujarati",
  "Urdu",
  "Kannada",
  "Odia",
  "Malayalam",
  "Punjabi",
  "Assamese",
  "Maithili",
  "Bhojpuri",
] as const;

/**
 * C3a: the doctor's own profile (biography, languages, experience); C3b-2: credentials change through HCQ review.
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §7): status strip, the public-profile form beside a live
 * preview, then the credentials table. Same validation, same save action, same messages.
 */
export function DoctorProfileEditor({
  workspaceId,
  data,
  places,
}: {
  workspaceId: string;
  data: DoctorProfileData;
  places: DoctorPreviewPlaces | null;
}) {
  const t = useTranslations("portal.doctorProfile");
  const tUi = useTranslations("portal.ui");
  const validate = (v: Values): FormError[] => {
    const out: FormError[] = [];
    const bio = v.biography.trim();
    if (bio.length > MAX)
      out.push({ field: "biography", message: t("biographyTooLong", { max: MAX }) });
    else if (/(verified|a-curexpress)/i.test(bio))
      out.push({ field: "biography", message: t("biographyWording") });
    if (
      v.languages.length > MAX_LANGUAGES ||
      v.languages.some((l) => l.length < 2 || l.length > 40)
    )
      out.push({ field: "languages", message: t("languagesInvalid") });
    if (v.yearsExperience.trim() && !/^(\d|[1-6]\d|70)$/.test(v.yearsExperience.trim()))
      out.push({ field: "yearsExperience", message: t("experienceInvalid") });
    return out;
  };
  const form = usePortalForm<Values>(
    {
      biography: data.biography,
      languages: data.languages,
      yearsExperience: data.yearsExperience === null ? "" : String(data.yearsExperience),
    },
    validate,
    {
      onSave: (v) =>
        saveDoctorProfile({
          workspaceId,
          biography: v.biography,
          languages: v.languages,
          yearsExperience: v.yearsExperience.trim() ? Number(v.yearsExperience.trim()) : null,
        }),
      fieldNames: {
        biography: "biography",
        languages: "languages",
        years_experience: "yearsExperience",
      },
    },
  );
  const v = form.values;
  const actions = useRef<HTMLDivElement>(null);
  const years = /^\d+$/.test(v.yearsExperience.trim()) ? Number(v.yearsExperience.trim()) : null;

  return (
    // The sticky save bar needs room at the end of the page only while there are unsaved changes.
    <div className={cn("mt-3.5 grid gap-3.5 md:mt-5 md:gap-6", form.dirty && "pb-24 md:pb-20")}>
      <LeaveGuard dirty={form.dirty} />
      <DoctorStatusStrip workspaceId={workspaceId} data={data} />
      <ContentGrid>
        <div className="min-w-0 lg:col-span-7">
          <PortalForm
            id="doctor-profile"
            form={form}
            inlineActions={actions}
            className="flex h-full flex-col gap-4"
          >
            <section
              aria-labelledby="doctor-public-profile"
              className="panel flex flex-1 flex-col bg-panel p-4 md:p-5 xl:p-6"
            >
              <h2 id="doctor-public-profile" className="text-lg font-semibold text-ink">
                {t("publicTitle")}
              </h2>
              <p className="text-sm text-body">{t("publicIntro")}</p>
              <div className="mt-3 grid gap-3.5 border-t border-line pt-3 md:mt-4 md:gap-5 md:pt-4">
                <Field
                  label={t("biography")}
                  hint={t("biographyHint")}
                  optionalLabel={tUi("optional")}
                  error={form.errorFor("biography")}
                  counter={tUi("characters", { count: v.biography.length, max: MAX })}
                >
                  {({ id, describedBy, invalid }) => (
                    <textarea
                      id={id}
                      rows={5}
                      className={cn(inputClass, "py-3")}
                      value={v.biography}
                      aria-invalid={invalid || undefined}
                      aria-describedby={describedBy}
                      onChange={(e) => form.update({ biography: e.target.value })}
                    />
                  )}
                </Field>
                <div className="grid gap-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start md:gap-5">
                  <Field
                    label={t("languages")}
                    hint={t("languagesChipsHint")}
                    optionalLabel={tUi("optional")}
                    error={form.errorFor("languages")}
                  >
                    {({ id, describedBy, invalid }) => (
                      <ChipsInput
                        id={id}
                        values={v.languages}
                        onChange={(languages) => form.update({ languages })}
                        max={MAX_LANGUAGES}
                        placeholder={t("languagesAdd")}
                        removeLabel={(language) => t("languageRemove", { language })}
                        suggestions={LANGUAGE_SUGGESTIONS}
                        describedBy={describedBy}
                        invalid={invalid}
                      />
                    )}
                  </Field>
                  <Field
                    label={t("experience")}
                    hint={t("experienceHint")}
                    optionalLabel={tUi("optional")}
                    error={form.errorFor("yearsExperience")}
                  >
                    {({ id, describedBy, invalid }) => (
                      <NumberStepper
                        id={id}
                        value={v.yearsExperience}
                        onChange={(yearsExperience) => form.update({ yearsExperience })}
                        min={0}
                        max={70}
                        decreaseLabel={t("stepDown")}
                        increaseLabel={t("stepUp")}
                        describedBy={describedBy}
                        invalid={invalid}
                      />
                    )}
                  </Field>
                </div>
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
        <div className="min-w-0 lg:col-span-5">
          <ProfilePreview
            workspaceId={workspaceId}
            name={data.fullName}
            speciality={data.speciality}
            qualifications={data.qualifications}
            verified={data.verification.state === "verified"}
            biography={v.biography}
            languages={v.languages}
            years={years}
            places={places}
          />
        </div>
        <div className="min-w-0 lg:col-span-12">
          <CredentialChanges workspaceId={workspaceId} data={data} />
        </div>
      </ContentGrid>
    </div>
  );
}

"use client";

import { BadgeCheck, FileSignature, Plus, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { DoctorProfileVM } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { Field, inputClass, LockedField } from "@/features/portal-shell/ui/fields";
import { FilePickerDrop } from "@/features/portal-shell/ui/file-picker";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";
import { Status } from "@/features/portal-shell/ui/status";
import { ProfileSection } from "@/features/shop/profile-form";

const LANGUAGES = [
  "English",
  "Hindi",
  "Marathi",
  "Bengali",
  "Tamil",
  "Telugu",
  "Gujarati",
  "Urdu",
] as const;
const STATES = ["pending_approval", "registered", "verified", "suspended_expired"] as const;
type Values = Pick<
  DoctorProfileVM,
  "name" | "qualifications" | "speciality" | "languages" | "experienceYears" | "biography"
>;

/** Doctor profile (brief §10 Doctor › Profile). Registration and agreement are read-only. */
export function DoctorProfileForm({ vm }: { vm: DoctorProfileVM }) {
  const t = useTranslations("portal.doctor.profile");
  const tUi = useTranslations("portal.ui");
  const format = useFormatter();
  const validate = (v: Values): FormError[] => {
    const out: FormError[] = [];
    if (!v.name.trim()) out.push({ field: "name", message: t("nameRequired") });
    if (!v.qualifications.some((q) => q.degree.trim()))
      out.push({ field: "qualifications", message: t("qualificationRequired") });
    if (
      v.experienceYears !== null &&
      (!Number.isInteger(v.experienceYears) || v.experienceYears < 0 || v.experienceYears > 70)
    )
      out.push({ field: "experience", message: t("experienceInvalid") });
    return out;
  };
  const form = usePortalForm<Values>(
    {
      name: vm.name,
      qualifications: vm.qualifications,
      speciality: vm.speciality,
      languages: vm.languages,
      experienceYears: vm.experienceYears,
      biography: vm.biography,
    },
    validate,
  );
  const v = form.values;
  const setQ = (i: number, patch: Partial<Values["qualifications"][number]>) =>
    form.update({
      qualifications: v.qualifications.map((q, j) => (j === i ? { ...q, ...patch } : q)),
    });
  return (
    <PortalForm id="doctor-profile" form={form}>
      <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-12">
        <div className="grid content-start gap-3.5 md:gap-5 lg:col-span-8">
          <ProfileSection
            id="basic"
            letter="A"
            title={t("sections.basic")}
            icon={UserRound}
            defaultOpen
          >
            <Field label={t("name")} required error={form.errorFor("name")}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  className={inputClass}
                  value={v.name}
                  autoComplete="name"
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  aria-required="true"
                  onChange={(e) => form.update({ name: e.target.value })}
                />
              )}
            </Field>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-ink">{t("photo")}</p>
              <FilePickerDrop
                label={t("photo")}
                hint={t("photoHint")}
                accept="image/jpeg,image/png"
              />
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">
                {t("qualifications")}{" "}
                <span aria-hidden="true" className="text-error">
                  *
                </span>
              </legend>
              <ul className="grid gap-3">
                {v.qualifications.map((q, i) => (
                  <li
                    key={i}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 rounded-xl border border-line p-3 *:first:col-span-2 *:nth-2:col-span-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem_auto] sm:items-end sm:*:first:col-span-1 sm:*:nth-2:col-span-1"
                  >
                    <Field label={t("degree")}>
                      {({ id }) => (
                        <input
                          id={id}
                          className={inputClass}
                          value={q.degree}
                          onChange={(e) => setQ(i, { degree: e.target.value })}
                        />
                      )}
                    </Field>
                    <Field label={t("institution")}>
                      {({ id }) => (
                        <input
                          id={id}
                          className={inputClass}
                          value={q.institution}
                          onChange={(e) => setQ(i, { institution: e.target.value })}
                        />
                      )}
                    </Field>
                    <Field label={t("year")}>
                      {({ id }) => (
                        <input
                          id={id}
                          inputMode="numeric"
                          maxLength={4}
                          className={inputClass}
                          value={q.year}
                          onChange={(e) => setQ(i, { year: e.target.value.replace(/\D/g, "") })}
                        />
                      )}
                    </Field>
                    <button
                      type="button"
                      aria-label={t("removeQualification", { n: i + 1 })}
                      disabled={v.qualifications.length === 1}
                      onClick={() =>
                        form.update({ qualifications: v.qualifications.filter((_, j) => j !== i) })
                      }
                      className="inline-flex size-11 items-center justify-center rounded-xl text-[#a1121a] hover:bg-[#fdecec] focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none disabled:opacity-40"
                    >
                      <Trash2 aria-hidden="true" className="size-5" />
                    </button>
                  </li>
                ))}
              </ul>
              {form.errorFor("qualifications") && (
                <p className="mt-2 text-sm font-medium text-error">
                  {form.errorFor("qualifications")}
                </p>
              )}
              <button
                type="button"
                onClick={() =>
                  form.update({
                    qualifications: [
                      ...v.qualifications,
                      { degree: "", institution: "", year: "" },
                    ],
                  })
                }
                className={cn(buttonClass.secondary, "mt-3")}
              >
                <Plus aria-hidden="true" className="size-4" />
                {t("addQualification")}
              </button>
            </fieldset>
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5">
              <Field label={t("speciality")}>
                {({ id }) => (
                  <input
                    id={id}
                    className={inputClass}
                    value={v.speciality}
                    onChange={(e) => form.update({ speciality: e.target.value })}
                  />
                )}
              </Field>
              <Field label={t("experience")} error={form.errorFor("experience")}>
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="number"
                    min={0}
                    max={70}
                    inputMode="numeric"
                    className={inputClass}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    value={v.experienceYears ?? ""}
                    onChange={(e) =>
                      form.update({
                        experienceYears: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                )}
              </Field>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">{t("languages")}</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {LANGUAGES.map((lang) => (
                  <label
                    key={lang}
                    className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-line px-3 hover:bg-page"
                  >
                    <input
                      type="checkbox"
                      className="size-5 accent-brand-blue"
                      checked={v.languages.includes(lang)}
                      onChange={(e) =>
                        form.update({
                          languages: e.target.checked
                            ? [...v.languages, lang]
                            : v.languages.filter((l) => l !== lang),
                        })
                      }
                    />
                    <span className="text-ink">{t(`languageOptions.${lang}`)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Field
              label={t("biography")}
              counter={tUi("characters", { count: v.biography.length, max: 600 })}
            >
              {({ id }) => (
                <textarea
                  id={id}
                  rows={4}
                  maxLength={600}
                  className={cn(inputClass, "py-3")}
                  value={v.biography}
                  onChange={(e) => form.update({ biography: e.target.value })}
                />
              )}
            </Field>
          </ProfileSection>

          <ProfileSection
            id="registration"
            letter="B"
            title={t("sections.registration")}
            icon={BadgeCheck}
            defaultOpen={false}
          >
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5">
              <LockedField label={t("regNumber")} value={vm.registration.number} />
              <LockedField label={t("authority")} value={vm.registration.authority} />
            </div>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-ink">{t("regStatus")}</p>
              <Status kind="doctorStatus" value={vm.registration.status} size="md" />
            </div>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-ink">{t("evidence")}</p>
              <FilePickerDrop label={t("evidence")} />
            </div>
          </ProfileSection>

          <ProfileSection
            id="agreement"
            letter="C"
            title={t("sections.agreement")}
            icon={FileSignature}
            defaultOpen={false}
          >
            <dl className="grid gap-4 sm:grid-cols-3">
              <div>
                <dt className="text-sm text-body">{t("agreementVersion")}</dt>
                <dd className="font-semibold text-ink">{vm.agreement.version ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-sm text-body">{t("agreementSigned")}</dt>
                <dd className="font-semibold text-ink">{f.date(format, vm.agreement.signedOn)}</dd>
              </div>
              <div>
                <dt className="text-sm text-body">{t("agreementStatus")}</dt>
                <dd className="font-semibold text-ink">
                  {t(`agreementStatuses.${vm.agreement.status}`)}
                </dd>
              </div>
            </dl>
          </ProfileSection>
        </div>

        <aside className="lg:sticky lg:top-20 lg:col-span-4 lg:self-start">
          <section aria-labelledby="verification-title" className="panel bg-panel p-4 md:p-5">
            <h2
              id="verification-title"
              className="flex items-center gap-2 text-base font-semibold text-ink"
            >
              <ShieldCheck aria-hidden="true" className="size-5 text-brand-blue" />
              {t("sections.verification")}
            </h2>
            <p className="mt-1 text-sm text-body">{t("verificationIntro")}</p>
            <ul className="mt-3 grid gap-3">
              {STATES.map((s) => (
                <li
                  key={s}
                  className={cn(
                    "rounded-xl p-3 ring-1",
                    s === vm.registration.status
                      ? "bg-tint-blue-soft ring-[#bfd3fe]"
                      : "bg-page ring-line",
                  )}
                >
                  <Status kind="doctorStatus" value={s} />
                  <p className="mt-1.5 text-sm text-ink">{t(`states.${s}`)}</p>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </PortalForm>
  );
}

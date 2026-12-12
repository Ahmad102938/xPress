"use client";

import { BadgeCheck, ShieldCheck, UserRound } from "lucide-react";
import { useFormatter } from "next-intl";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Card } from "@/features/portal-shell/ui/card";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";
import { saveDoctorProfile } from "./actions";
import { AgreementUpload, CredentialChanges } from "./credential-changes";
import type { DoctorProfileData } from "./data";

type Values = { biography: string; languages: string; yearsExperience: string };
const MAX = 1500;

const splitLanguages = (v: string) =>
  v
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** C3a: the doctor's own profile (biography, languages, experience); C3b-2: credentials change through HCQ review. */
export function DoctorProfileEditor({
  workspaceId,
  data,
}: {
  workspaceId: string;
  data: DoctorProfileData;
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
    const langs = splitLanguages(v.languages);
    if (langs.length > 10 || langs.some((l) => l.length < 2 || l.length > 40))
      out.push({ field: "languages", message: t("languagesInvalid") });
    if (v.yearsExperience.trim() && !/^(\d|[1-6]\d|70)$/.test(v.yearsExperience.trim()))
      out.push({ field: "yearsExperience", message: t("experienceInvalid") });
    return out;
  };
  const form = usePortalForm<Values>(
    {
      biography: data.biography,
      languages: data.languages.join(", "),
      yearsExperience: data.yearsExperience === null ? "" : String(data.yearsExperience),
    },
    validate,
    {
      onSave: (v) =>
        saveDoctorProfile({
          workspaceId,
          biography: v.biography,
          languages: splitLanguages(v.languages),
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
  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-8">
        <PortalForm id="doctor-profile" form={form}>
          <Card title={t("aboutTitle")} icon={UserRound}>
            <div className="grid gap-5 px-4 pb-5 sm:px-5">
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
              <Field
                label={t("languages")}
                hint={t("languagesHint")}
                optionalLabel={tUi("optional")}
                error={form.errorFor("languages")}
              >
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    className={inputClass}
                    value={v.languages}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => form.update({ languages: e.target.value })}
                  />
                )}
              </Field>
              <Field
                label={t("experience")}
                optionalLabel={tUi("optional")}
                error={form.errorFor("yearsExperience")}
              >
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    inputMode="numeric"
                    maxLength={2}
                    className={cn(inputClass, "max-w-32")}
                    value={v.yearsExperience}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => form.update({ yearsExperience: e.target.value })}
                  />
                )}
              </Field>
            </div>
          </Card>
        </PortalForm>
      </div>
      <div className="grid min-w-0 content-start gap-5 lg:col-span-4">
        <VerificationCard workspaceId={workspaceId} data={data} />
        <CredentialChanges workspaceId={workspaceId} data={data} />
        <p className="flex items-center gap-1.5 px-1 text-sm text-ink">
          {data.registrationVerified ? (
            <>
              <BadgeCheck aria-hidden="true" className="size-4 text-green-ink" />
              {t("registrationChecked")}
            </>
          ) : (
            t("registrationNotChecked")
          )}
        </p>
      </div>
    </div>
  );
}

/** C3b-1: the doctor's verification state (set by HCQ) and whether bookings are switched on. */
function VerificationCard({ workspaceId, data }: { workspaceId: string; data: DoctorProfileData }) {
  const t = useTranslations("portal.doctorVerification");
  const format = useFormatter();
  const v = data.verification;
  return (
    <Card title={t("title")} icon={ShieldCheck}>
      <div className="grid gap-2 px-4 pb-5 text-sm sm:px-5">
        <p className="font-semibold text-ink">{t(`states.${v.state}`)}</p>
        {v.state === "verified" && v.validUntil && (
          <p className="text-body">
            {t("validUntil", {
              date: format.dateTime(new Date(v.validUntil), { dateStyle: "medium" }),
            })}
          </p>
        )}
        {v.state === "revoked" && v.revokeReason && (
          <p className="text-ink">{t("reason", { reason: v.revokeReason })}</p>
        )}
        <p className="text-body">{t(`explain.${v.state}`)}</p>
        <p className="text-ink">{data.bookingEnabled ? t("bookingOn") : t("bookingOff")}</p>
        <AgreementUpload workspaceId={workspaceId} uploadedOn={data.agreementUploadedOn} />
      </div>
    </Card>
  );
}

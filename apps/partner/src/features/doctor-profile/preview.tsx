"use client";

import { useState } from "react";
import { ChevronDown, ExternalLink, Stethoscope } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn, RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import { initialsOf } from "@/features/portal-shell/types";
import type { DoctorEntry, DoctorPreviewPlaces } from "./data";
import { EntrySummary } from "./entry-summary";

/**
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §7): "How patients see you". A faithful lookalike of the
 * public doctor card (apps may not import each other), built from the form's current values so it updates as the
 * doctor types. No "Book" button; online is shown as not bookable (no online booking exists yet).
 * Below 1024px it is a disclosure (collapsed); from 1024px it is always open.
 */
export function ProfilePreview({
  workspaceId,
  name,
  speciality,
  qualifications,
  verified,
  biography,
  languages,
  years,
  photoUrl,
  conditions,
  education,
  experience,
  places,
}: {
  workspaceId: string;
  name: string;
  speciality: string;
  qualifications: string;
  verified: boolean;
  biography: string;
  languages: string[];
  years: number | null;
  /** DP1 */
  photoUrl: string | null;
  conditions: string[];
  education: DoctorEntry[];
  experience: DoctorEntry[];
  /** null: the clinic list could not be loaded. */
  places: DoctorPreviewPlaces | null;
}) {
  const t = useTranslations("portal.doctorProfile.preview");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const rupees = (p: number) =>
    format.number(p / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const facts = [
    years !== null ? t("years", { years }) : null,
    languages.length ? languages.join(", ") : null,
  ].filter(Boolean);
  const contentId = `${workspaceId}-preview`;

  return (
    <section
      aria-labelledby={`${contentId}-title`}
      className="panel flex h-full flex-col bg-panel p-4 md:p-5 xl:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 id={`${contentId}-title`} className="text-lg font-semibold text-ink">
            {t("title")}
          </h2>
          <p className="text-sm text-body">{t("intro")}</p>
        </div>
        {places?.publicUrl && (
          <a
            href={places.publicUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
          >
            {t("openPublic")}
            <ExternalLink aria-hidden="true" className="size-4" />
            <span className="sr-only"> {t("opensNewTab")}</span>
          </a>
        )}
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((v) => !v)}
        className="mt-3 inline-flex min-h-11 items-center gap-2 self-start rounded-lg px-1 text-sm font-semibold text-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none lg:hidden"
      >
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
        {open ? t("hide") : t("show")}
      </button>
      <div
        id={contentId}
        className={cn("mt-3 border-t border-line pt-3 md:mt-4 md:pt-4", !open && "hidden lg:block")}
      >
        <div className="grid gap-4 rounded-xl bg-page p-4">
          <div className="flex gap-3">
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- same-origin byte route, private cache
              <img
                src={photoUrl}
                alt=""
                className="size-12 shrink-0 rounded-xl bg-panel object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-base font-bold text-brand-blue"
              >
                {initialsOf(name) || "·"}
              </span>
            )}
            <div className="grid min-w-0 gap-1">
              <p className="text-base font-semibold break-words text-ink">{name}</p>
              {verified ? <VerifiedBadge /> : <RegisteredBadge />}
              {(speciality || qualifications) && (
                <p className="inline-flex items-start gap-1.5 text-sm text-ink">
                  <Stethoscope
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-brand-blue"
                  />
                  <span className="break-words">
                    {[speciality, qualifications].filter(Boolean).join(" · ")}
                  </span>
                </p>
              )}
              {facts.length > 0 && <p className="text-sm text-body">{facts.join(" · ")}</p>}
            </div>
          </div>
          <p
            className={cn(
              "text-sm break-words whitespace-pre-line",
              biography.trim() ? "text-ink" : "text-body italic",
            )}
          >
            {biography.trim() || t("noBiography")}
          </p>
          {conditions.length > 0 && (
            <div className="border-t border-line pt-3 text-sm">
              <h3 className="font-semibold text-ink">{t("treats")}</h3>
              <p className="mt-1 break-words text-ink">{conditions.join(", ")}</p>
            </div>
          )}
          {education.length > 0 && (
            <div className="border-t border-line pt-3 text-sm">
              <h3 className="font-semibold text-ink">{t("education")}</h3>
              <EntrySummary entries={education} kind="education" />
            </div>
          )}
          {experience.length > 0 && (
            <div className="border-t border-line pt-3 text-sm">
              <h3 className="font-semibold text-ink">{t("experience")}</h3>
              <p className="text-xs text-body">{t("experienceNote")}</p>
              <EntrySummary entries={experience} kind="experience" />
            </div>
          )}
          <div className="border-t border-line pt-3">
            <h3 className="text-sm font-semibold text-ink">{t("where")}</h3>
            {places === null ? (
              <p className="mt-2 text-sm text-body">{t("unavailable")}</p>
            ) : (
              <ul className="mt-2 grid gap-1.5 text-sm">
                {places.clinics.map((c) => (
                  <li key={c.reference} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words text-ink">{c.name}</span>
                    <span className="shrink-0 font-semibold text-ink">
                      {c.feePaise === null ? (
                        <span className="font-normal text-body">{t("feeNotSet")}</span>
                      ) : (
                        rupees(c.feePaise)
                      )}
                    </span>
                  </li>
                ))}
                {places.clinics.length === 0 && (
                  <li className="text-body">
                    {t("notLinked")}{" "}
                    <Link
                      href={workspaceHref(workspaceId, "doctor/clinics")}
                      className="font-semibold text-brand-blue underline-offset-4 hover:underline"
                    >
                      {t("linkClinics")}
                    </Link>
                  </li>
                )}
                {places.online && (
                  <li className="flex items-baseline justify-between gap-3 text-body">
                    <span>{t("online")}</span>
                    <span className="shrink-0 text-right">
                      {places.online.feePaise === null
                        ? t("onlineNoFee")
                        : t("onlineFee", { fee: rupees(places.online.feePaise) })}
                    </span>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

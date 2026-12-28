"use client";

import { useState } from "react";
import { ChevronDown, Clock, ImagePlus, MapPin } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import { initialsOf } from "@/features/portal-shell/types";

/** What the preview shows besides the form's own values (read on the server from existing loaders). */
export interface ClinicPreviewFacts {
  name: string;
  address: string;
  /** The current approved logo (60 s link), or null. */
  logoUrl: string | null;
  /** Today's opening line, "Opening hours not set" when none, or null when the hours could not be read. */
  hoursText: string | null;
  /** Linked doctors with their fee here; null when they could not be read. */
  doctors:
    { key: string; name: string; speciality: string | null; feePaise: number | null }[] | null;
}

/**
 * UI-R2 (docs/specs/partner-ui-r2-clinic.md §7.3): "How patients see your clinic", built from the form's current
 * values so it updates while the clinic types. No Book button and no ratings. Below 1024px it is a collapsed
 * disclosure; from 1024px always open.
 */
export function ClinicPreview({
  workspaceId,
  facts,
  description,
  facilities,
  accessibility,
  customFacilities = [],
  customAccessibility = [],
  photos = [],
}: {
  workspaceId: string;
  facts: ClinicPreviewFacts;
  description: string;
  facilities: string[];
  accessibility: string[];
  /** C11: the clinic's own tags, shown after the fixed ones (as on the patient page). */
  customFacilities?: string[];
  customAccessibility?: string[];
  /** C11: ids of the visible photos, in order; the first three show. */
  photos?: string[];
}) {
  const t = useTranslations("portal.clinicProfile.preview");
  const tP = useTranslations("portal.clinicProfile");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const rupees = (p: number) =>
    format.number(p / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const chips = [
    ...facilities.map((k) => tP(`facilities.${k}` as never)),
    ...customFacilities,
    ...accessibility.map((k) => tP(`accessibility.${k}` as never)),
    ...customAccessibility,
  ].filter((c) => c.trim() !== "");
  const contentId = `${workspaceId}-clinic-preview`;

  return (
    <section
      aria-labelledby={`${contentId}-title`}
      className="panel flex flex-col bg-panel p-4 md:p-5 xl:p-6"
    >
      <h2 id={`${contentId}-title`} className="text-lg font-semibold text-ink">
        {t("title")}
      </h2>
      <p className="text-sm text-body">{t("intro")}</p>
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
            {facts.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- a 60 s signed link; next/image cannot optimise it
              <img
                src={facts.logoUrl}
                alt=""
                className="size-12 shrink-0 rounded-xl border border-line bg-panel object-contain"
              />
            ) : (
              <span className="grid shrink-0 justify-items-center gap-1">
                <span
                  aria-hidden="true"
                  className="flex size-12 items-center justify-center rounded-xl bg-tint-blue text-base font-bold text-brand-blue"
                >
                  {initialsOf(facts.name) || "·"}
                </span>
              </span>
            )}
            <div className="grid min-w-0 gap-1">
              <p className="text-base font-semibold break-words text-ink">{facts.name}</p>
              {facts.address && (
                <p className="inline-flex items-start gap-1.5 text-sm text-ink">
                  <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-blue" />
                  <span className="break-words">{facts.address}</span>
                </p>
              )}
              {facts.hoursText && (
                <p className="inline-flex items-start gap-1.5 text-sm text-body">
                  <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  {facts.hoursText}
                </p>
              )}
            </div>
          </div>
          {!facts.logoUrl && (
            <a
              href="#clinic-logo"
              className="-mt-2 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
            >
              <ImagePlus aria-hidden="true" className="size-4" />
              {t("addLogo")}
            </a>
          )}
          <p
            className={cn(
              "text-sm break-words whitespace-pre-line",
              description.trim() ? "text-ink" : "text-body italic",
            )}
          >
            {description.trim() || t("noDescription")}
          </p>
          {chips.length > 0 && (
            <ul aria-label={t("facilities")} className="flex flex-wrap gap-1.5">
              {chips.map((c, i) => (
                <li
                  key={`${i}-${c}`}
                  lang={/[\u0900-\u097F]/.test(c) ? "hi" : undefined}
                  className="rounded-full bg-panel px-2.5 py-0.5 text-xs font-medium text-ink ring-1 ring-line"
                >
                  {c}
                </li>
              ))}
            </ul>
          )}
          {photos.length > 0 && (
            <ul aria-label={t("photos")} className="grid grid-cols-3 gap-2">
              {photos.slice(0, 3).map((id, i) => (
                <li key={id}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- same-origin byte route, private cache */}
                  <img
                    src={`/api/photo/clinic/${workspaceId}/${id}`}
                    alt={t("photoAlt", { n: i + 1, name: facts.name })}
                    loading="lazy"
                    className="aspect-[4/3] w-full rounded-lg border border-line bg-panel object-cover"
                  />
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-line pt-3">
            <h3 className="text-sm font-semibold text-ink">{t("doctors")}</h3>
            {facts.doctors === null ? (
              <p className="mt-2 text-sm text-body">{t("doctorsUnavailable")}</p>
            ) : facts.doctors.length === 0 ? (
              <p className="mt-2 text-sm text-body">
                {t("noDoctors")}{" "}
                <Link
                  href={workspaceHref(workspaceId, "clinic/doctors")}
                  className="font-semibold text-brand-blue underline-offset-4 hover:underline"
                >
                  {t("inviteDoctors")}
                </Link>
              </p>
            ) : (
              <ul className="mt-2 grid gap-1.5 text-sm">
                {facts.doctors.map((d) => (
                  <li key={d.key} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words text-ink">
                      {d.name}
                      {d.speciality && <span className="text-body"> · {d.speciality}</span>}
                    </span>
                    <span className="shrink-0 font-semibold text-ink">
                      {d.feePaise === null ? (
                        <span className="font-normal text-body">{t("feeNotSet")}</span>
                      ) : (
                        rupees(d.feePaise)
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

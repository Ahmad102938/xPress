"use client";

import { ArrowRight, Building2, MapPin, Stethoscope } from "lucide-react";
import { useTranslations } from "next-intl";
import type { DirectoryRow } from "@acurexpress/db/directory";
import { cn, RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { ProfileLink } from "./profile-link";
import { Link } from "@/i18n/navigation";
import { doctorPlace } from "../doctor-place";
import { detailHref } from "../links";

const chip =
  "inline-flex items-center rounded-md bg-page px-2 py-0.5 text-[13px] leading-[18px] font-medium text-ink ring-1 ring-line";

/**
 * Home "Doctors and clinics near you" card (docs/specs/listing-l1-public-directory.md §6.4): a tall card
 * with a type tile, the name, one detail line, mode chips and one action. Only fields the database sent
 * are shown (no fee, rating, slot or Book button). Doctors carry the plain Registered label, never the
 * Verified badge; clinics carry no badge.
 */
export function NearbyCard({ row }: { row: DirectoryRow }) {
  const t = useTranslations("directory.home");
  const td = useTranslations("directory");
  if (row.type === "shop") return null;
  const href = detailHref(row.type, row.reference);
  const doctor = row.type === "doctor";
  const Icon = doctor ? Stethoscope : Building2;
  const meta = doctor
    ? typeof row.years_experience === "number" && row.years_experience > 0
      ? t("yearsShort", { years: row.years_experience })
      : null
    : row.distance_km !== undefined
      ? t("away", { distance: row.distance_km })
      : null;
  const detail = doctor
    ? [row.speciality, doctorPlace(row, td).text].filter(Boolean).join(" · ") // BP0a B2: where, not degrees
    : [row.area, row.city].filter(Boolean).join(", ");
  const chips: string[] = doctor
    ? row.online_only || row.consult_mode === "online"
      ? [t("online")]
      : row.consult_mode === "both"
        ? [t("atClinic"), t("online")]
        : [t("atClinic")]
    : (row.specialities ?? []).slice(0, 2);

  return (
    <article
      aria-labelledby={`${row.reference}-near`}
      className="group flex h-full flex-col rounded-xl border border-line bg-panel p-3 transition-shadow hover:shadow-md motion-reduce:transition-none"
    >
      <div className="flex min-h-6 items-center justify-between gap-2">
        {doctor ? (
          row.type === "doctor" && row.verification ? (
            <VerifiedBadge compact className="md:text-xs md:leading-4" />
          ) : (
            <RegisteredBadge compact className="md:text-xs md:leading-4" />
          )
        ) : (
          <span className="inline-flex items-center rounded-full bg-tint-blue px-2 py-0.5 text-[13px] leading-[18px] font-semibold text-deep-blue">
            {t("clinic")}
          </span>
        )}
        {meta && (
          <span className="text-[13px] leading-[18px] font-semibold text-body tabular-nums md:text-xs">
            {meta}
          </span>
        )}
      </div>
      <div
        aria-hidden="true"
        className={cn(
          "mt-2.5 hidden h-24 items-center justify-center rounded-lg md:flex",
          doctor ? "bg-tint-green" : "bg-tint-blue-soft",
        )}
      >
        <Icon
          className={cn("size-9 stroke-[1.5]", doctor ? "text-brand-green" : "text-brand-blue")}
        />
      </div>
      <h3
        id={`${row.reference}-near`}
        className="mt-2 text-base leading-snug font-bold text-ink md:mt-3"
      >
        <ProfileLink type={doctor ? "doctor" : "clinic"} reference={row.reference}>
          {row.name}
        </ProfileLink>
      </h3>
      {detail && (
        <p className="mt-0.5 flex items-start gap-1 text-sm text-body">
          {!doctor && <MapPin aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted" />}
          <span className="line-clamp-2">{detail}</span>
        </p>
      )}
      {chips.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <li key={c} className={chip}>
              {c}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto pt-2.5 md:pt-3">
        <Link
          href={href}
          aria-describedby={`${row.reference}-near`}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-deep-blue px-3 text-sm font-semibold text-white hover:bg-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          {doctor ? t("viewProfile") : t("viewClinic")}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
    </article>
  );
}

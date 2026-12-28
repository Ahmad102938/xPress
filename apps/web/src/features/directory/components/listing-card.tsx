"use client";

import { Clock, MapPin, Navigation, Phone, Video } from "lucide-react";
import { useTranslations } from "next-intl";
import type { DirectoryRow } from "@acurexpress/db/directory";
import { cn, RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { doctorPlace } from "../doctor-place";
import { DoctorAvatar } from "../clinic/doctor-avatar";
import { detailHref, directionsUrl, formatPhone, telHref } from "../links";

const action =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-line px-3 text-sm font-semibold text-ink hover:border-brand-blue hover:text-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none";

/**
 * One directory result (docs/specs/listing-l1-public-directory.md §3). Only fields the database sent are
 * shown; nothing is invented (no fee, rating, slot or Book button). Doctors carry the plain Registered
 * Doctor label, never the Verified badge.
 */
export function ListingCard({
  row,
  distance,
  selected = false,
  onSelect,
  compact = false,
}: {
  row: DirectoryRow;
  distance?: string | null;
  selected?: boolean;
  onSelect?: () => void;
  compact?: boolean;
}) {
  const t = useTranslations("directory");
  const href = detailHref(row.type, row.reference);
  const place = [row.type !== "doctor" ? row.area : null, row.city].filter(Boolean).join(", ");
  const tel = row.type !== "doctor" ? telHref(row.phone) : null;
  const directions =
    row.type !== "doctor"
      ? directionsUrl({
          lat: row.lat,
          lng: row.lng,
          address: [row.area, row.city, row.pincode].filter(Boolean).join(", "),
        })
      : null;
  const directionsLabel =
    row.type !== "doctor" && row.lat !== undefined ? t("directions") : t("directionsByAddress");
  // A doctor's facts on one line: speciality, degrees, years.
  const facts =
    row.type === "doctor"
      ? [
          row.speciality,
          row.qualifications,
          !compact && typeof row.years_experience === "number"
            ? t("experience", { years: row.years_experience })
            : null,
        ].filter(Boolean)
      : [];
  return (
    <article
      aria-labelledby={`${row.reference}-name`}
      className={cn(
        "flex h-full flex-col gap-1.5 rounded-lg border bg-panel p-3 shadow-sm",
        selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line",
      )}
      onMouseEnter={onSelect}
      onFocus={onSelect}
    >
      <div className="flex items-start gap-2.5">
        {row.type === "doctor" && <DoctorAvatar name={row.name} className="size-11" />}
        {/* C2b-3c, S-UI1c: the clinic's or shop's HCQ-approved logo; decorative (the name follows). */}
        {row.type !== "doctor" && row.logo && (
          // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
          <img
            src={`/api/directory/logo/${row.reference}?v=${row.logo}`}
            alt=""
            width={40}
            height={40}
            loading="lazy"
            className="size-10 shrink-0 rounded-md border border-line bg-panel object-contain"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <h3
                id={`${row.reference}-name`}
                className="min-w-0 text-base leading-snug font-semibold break-words"
              >
                <Link
                  href={href}
                  className="hover:text-brand-blue focus-visible:underline focus-visible:outline-none"
                >
                  {row.name}
                </Link>
              </h3>
              {/* C3b-1: the badge comes only from `verification` (never from the legacy `badge` key). */}
              {row.type === "doctor" &&
                (row.verification ? <VerifiedBadge compact /> : <RegisteredBadge compact />)}
            </div>
            {distance && (
              <span className="shrink-0 text-sm font-semibold text-body">{distance}</span>
            )}
          </div>
          {facts.length > 0 && <p className="mt-0.5 text-sm text-body">{facts.join(" · ")}</p>}
          {row.type === "doctor" && (
            <p className="mt-0.5 flex items-center gap-1 text-sm text-body">
              {doctorPlace(row, t).online ? (
                <Video aria-hidden="true" className="size-4 shrink-0 text-muted" />
              ) : (
                <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted" />
              )}
              {doctorPlace(row, t).text}
            </p>
          )}
          {row.type !== "doctor" && place && (
            <p className="mt-0.5 flex items-center gap-1 text-sm text-body">
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted" />
              {place}
            </p>
          )}
        </div>
      </div>
      {row.type !== "doctor" && (
        <>
          {(row.type === "shop" || (row.type === "clinic" && row.has_hours !== undefined)) && (
            <p
              className={cn(
                "flex items-center gap-1 text-sm font-semibold",
                row.has_hours && row.open_now ? "text-green-ink" : "text-body",
              )}
            >
              <Clock aria-hidden="true" className="size-4 shrink-0" />
              {row.has_hours ? (row.open_now ? t("openNow") : t("closedNow")) : t("hoursNotListed")}
            </p>
          )}
          {row.type === "clinic" && row.specialities && row.specialities.length > 0 && (
            <p className="text-sm text-body">{row.specialities.slice(0, 3).join(", ")}</p>
          )}
          {!compact && (
            <div className="mt-auto flex flex-wrap gap-2 pt-1.5">
              {tel && row.phone && (
                <a
                  href={tel}
                  className={cn(action, "max-md:flex-1")}
                  aria-label={t("callName", { name: row.name })}
                >
                  <Phone aria-hidden="true" className="size-4" />
                  {/* Phones: one short word keeps both buttons on one line; tapping it dials the number. */}
                  <span className="md:hidden">{t("call")}</span>
                  <span className="max-md:hidden">{formatPhone(row.phone)}</span>
                </a>
              )}
              {directions && (
                <a
                  href={directions}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(action, "whitespace-nowrap max-md:flex-1")}
                  aria-label={t("directionsName", { label: directionsLabel, name: row.name })}
                >
                  <Navigation aria-hidden="true" className="size-4" />
                  {directionsLabel}
                </a>
              )}
            </div>
          )}
        </>
      )}
    </article>
  );
}

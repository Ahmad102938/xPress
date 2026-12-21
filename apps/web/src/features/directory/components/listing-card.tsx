"use client";

import { Clock, MapPin, Navigation, Phone, Stethoscope, Video } from "lucide-react";
import { useTranslations } from "next-intl";
import type { DirectoryRow } from "@acurexpress/db/directory";
import { cn, RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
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
  return (
    <article
      aria-labelledby={`${row.reference}-name`}
      className={cn(
        "flex h-full flex-col gap-2 rounded-lg border bg-panel p-3 shadow-sm",
        selected ? "border-brand-blue ring-2 ring-brand-blue/30" : "border-line",
      )}
      onMouseEnter={onSelect}
      onFocus={onSelect}
    >
      <div className="flex items-start justify-between gap-2">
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
        <h3
          id={`${row.reference}-name`}
          className="min-w-0 flex-1 text-base leading-snug font-semibold"
        >
          <Link
            href={href}
            className="hover:text-brand-blue focus-visible:underline focus-visible:outline-none"
          >
            {row.name}
          </Link>
        </h3>
        {distance && <span className="shrink-0 text-sm font-semibold text-body">{distance}</span>}
      </div>
      {row.type === "doctor" ? (
        <>
          {/* C3b-1: the badge comes only from `verification` (never from the legacy `badge` key). */}
          {row.verification ? (
            <VerifiedBadge className="self-start" />
          ) : (
            <RegisteredBadge className="self-start" />
          )}
          {row.speciality && (
            <p className="flex items-center gap-1 text-sm text-ink">
              <Stethoscope aria-hidden="true" className="size-4 shrink-0 text-muted" />
              {row.speciality}
            </p>
          )}
          {row.qualifications && <p className="text-sm text-body">{row.qualifications}</p>}
          {!compact && typeof row.years_experience === "number" && (
            <p className="text-sm text-body">{t("experience", { years: row.years_experience })}</p>
          )}
          <p className="flex items-center gap-1 text-sm text-body">
            {row.online_only ? (
              <>
                <Video aria-hidden="true" className="size-4 shrink-0 text-muted" />
                {t("onlineConsultation")}
              </>
            ) : (
              <>
                <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted" />
                {row.city}
                {row.consult_mode === "both" ? ` · ${t("alsoOnline")}` : ""}
              </>
            )}
          </p>
        </>
      ) : (
        <>
          {place && (
            <p className="flex items-center gap-1 text-sm text-body">
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted" />
              {place}
            </p>
          )}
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
            <div className="mt-auto flex flex-wrap gap-2 pt-1">
              {tel && row.phone && (
                <a href={tel} className={action} aria-label={t("callName", { name: row.name })}>
                  <Phone aria-hidden="true" className="size-4" />
                  {formatPhone(row.phone)}
                </a>
              )}
              {directions && (
                <a
                  href={directions}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={action}
                  aria-label={t("directionsName", { name: row.name })}
                >
                  <Navigation aria-hidden="true" className="size-4" />
                  {row.lat !== undefined ? t("directions") : t("directionsByAddress")}
                </a>
              )}
            </div>
          )}
        </>
      )}
    </article>
  );
}

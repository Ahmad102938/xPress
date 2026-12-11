"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { DirectoryRow, DirectoryType } from "@acurexpress/db/directory";
import { SectionHeader } from "@/components/ui/section-header";
import { useLocation } from "@/features/location/location-provider";
import { DIRECTORY_PATHS } from "../links";
import { ListingCard } from "./listing-card";
import { NearbyCard } from "./nearby-card";

/**
 * A Home row of real listings for the visitor's saved place (docs/specs/listing-l1-public-directory.md
 * §6.4). Loaded after the page opens (Home is prerendered; the place lives on the device). Hidden while
 * nothing is known, when there are no listings, and on any error: nothing is ever invented.
 */
export function DirectoryHomeRow({
  type,
  id,
  title,
  className,
  limit = 8,
}: {
  type: DirectoryType;
  id: string;
  title: string;
  className?: string;
  limit?: number;
}) {
  const t = useTranslations("directory.home");
  const { location } = useLocation();
  const [rows, setRows] = useState<DirectoryRow[] | null>(null);
  // L1.1 §16: nothing near the place → the nearest listed places (shops/clinics) or online doctors.
  const [fallback, setFallback] = useState(false);
  const pin =
    location.pincode && /^[1-9][0-9]{5}$/.test(location.pincode) ? location.pincode : null;
  const city = location.city;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ type, limit: String(limit) });
    if (pin) params.set("pin", pin);
    if (city) params.set("city", city);
    if (!pin && !city) return;
    fetch(`/api/directory?${params.toString()}`, { signal: controller.signal })
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{
              rows: DirectoryRow[];
              nearest?: DirectoryRow[];
              online?: DirectoryRow[];
            }>)
          : { rows: [] },
      )
      .then((page: { rows: DirectoryRow[]; nearest?: DirectoryRow[]; online?: DirectoryRow[] }) => {
        const extra = page.nearest ?? page.online ?? [];
        const useFallback = page.rows.length === 0 && extra.length > 0;
        setFallback(useFallback);
        setRows(useFallback ? extra : page.rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRows([]);
      });
    return () => controller.abort();
  }, [type, pin, city, limit]);

  if (!rows || rows.length === 0) return null;
  return (
    <section aria-labelledby={id} className={className} data-testid={`${id}-section`}>
      <SectionHeader
        id={id}
        title={
          fallback
            ? type === "independent_doctor"
              ? t("onlineTitleDoctors")
              : t("nearestTitleClinics")
            : title
        }
        subtitle={
          fallback
            ? t("nearestSubtitle", { place: city ?? pin ?? "" })
            : t("subtitle", { place: city ?? pin ?? "" })
        }
        accent="green"
        viewAllHref={DIRECTORY_PATHS[type]}
      />
      <ul tabIndex={0} aria-labelledby={id} className="scroller -mx-4 gap-3 px-4 pb-1">
        {rows.map((row) => (
          <li
            key={row.reference}
            className={row.type === "shop" ? "w-[17.5rem] shrink-0" : "w-[15rem] shrink-0"}
          >
            {row.type === "shop" ? (
              <ListingCard
                row={row}
                compact
                distance={row.distance_km !== undefined ? `${row.distance_km} km` : null}
              />
            ) : (
              <NearbyCard row={row} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

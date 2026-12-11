"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { DirectoryRow } from "@acurexpress/db/directory";
import { Link } from "@/i18n/navigation";
import { useLocation } from "@/features/location/location-provider";
import { ListingCard } from "./listing-card";
import { NearbyCard } from "./nearby-card";

/**
 * Signed-in Home "Near you" (docs/specs/listing-l1-public-directory.md §6.4): real doctors and clinics for
 * the saved place, loaded on the device. The section heading stays (no layout jump); when nothing is
 * listed it says so and links to the directory. Nothing is ever invented.
 */
export function NearYouRows() {
  const t = useTranslations("directory.home");
  const { location } = useLocation();
  const [rows, setRows] = useState<DirectoryRow[] | null>(null);
  const pin =
    location.pincode && /^[1-9][0-9]{5}$/.test(location.pincode) ? location.pincode : null;
  const city = location.city;

  useEffect(() => {
    if (!pin && !city) return;
    const controller = new AbortController();
    const load = async (type: "independent_doctor" | "clinic") => {
      const params = new URLSearchParams({ type, limit: "4" });
      if (pin) params.set("pin", pin);
      if (city) params.set("city", city);
      const r = await fetch(`/api/directory?${params.toString()}`, { signal: controller.signal });
      if (!r.ok) return [];
      const page = (await r.json()) as {
        rows: DirectoryRow[];
        nearest?: DirectoryRow[];
        online?: DirectoryRow[];
      };
      // L1.1 §16: near doctors, else online doctors; near clinics, else the nearest listed clinics.
      return page.rows.length > 0 ? page.rows : (page.online ?? page.nearest ?? []);
    };
    Promise.all([load("independent_doctor"), load("clinic")])
      .then(([doctors, clinics]) => setRows([...doctors, ...clinics.slice(0, 2)]))
      .catch(() => {
        if (!controller.signal.aborted) setRows([]);
      });
    return () => controller.abort();
  }, [pin, city]);

  if (rows === null)
    return (
      <div
        aria-hidden="true"
        className="h-40 animate-pulse rounded-lg bg-tint-blue-soft motion-reduce:animate-none"
      />
    );
  if (rows.length === 0)
    return (
      <p className="text-sm text-body">
        {t("empty", { place: city ?? pin ?? "" })}{" "}
        <Link href="/doctors" className="font-semibold text-brand-blue underline">
          {t("browse")}
        </Link>
      </p>
    );
  return (
    <ul tabIndex={0} aria-label={t("listLabel")} className="scroller -mx-4 gap-3 px-4 pb-1">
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
  );
}

"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Clock, Navigation, Phone, Store } from "lucide-react";
import { useTranslations } from "next-intl";
import type { DirectoryRow } from "@acurexpress/db/directory";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { useLocation } from "@/features/location/location-provider";
import { detailHref, directionsUrl, telHref } from "../links";
import { DirectoryMap, type MapPoint } from "./directory-map";

type ShopRow = Extract<DirectoryRow, { type: "shop" }>;

const LIST_LIMIT = 4;
const action =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none md:px-3 pointer-fine:min-h-9";

/**
 * Home "Medical shops near you" (docs/specs/listing-l2-partner-pins.md §4.3): a short list of listed shops
 * near the saved place (or the nearest ones) beside the real Google map of those with a confirmed pin.
 * Choosing a card highlights its pin; choosing a pin selects its card. Shows `fallback` (the illustrated
 * teaser) while loading, when no shop is listed nearby, and on any error: nothing is ever invented.
 */
export function HomeShopsMap({ fallback }: { fallback: ReactNode }) {
  const t = useTranslations("directory");
  const th = useTranslations("directory.home");
  const { location } = useLocation();
  const [rows, setRows] = useState<ShopRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const pin =
    location.pincode && /^[1-9][0-9]{5}$/.test(location.pincode) ? location.pincode : null;
  const city = location.city;
  const place = city ?? pin ?? "";
  const hasKey = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY);

  useEffect(() => {
    if (!pin && !city) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ type: "shop", limit: "20" });
    if (pin) params.set("pin", pin);
    if (city) params.set("city", city);
    fetch(`/api/directory?${params.toString()}`, { signal: controller.signal })
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{ rows: DirectoryRow[]; nearest?: DirectoryRow[] }>)
          : { rows: [] },
      )
      .then((page: { rows: DirectoryRow[]; nearest?: DirectoryRow[] }) => {
        const all = page.rows.length > 0 ? page.rows : (page.nearest ?? []);
        const shops = all.filter((row): row is ShopRow => row.type === "shop");
        setRows(shops);
        setSelected(shops[0]?.reference ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRows([]);
      });
    return () => controller.abort();
  }, [pin, city]);

  if (!rows || rows.length === 0) return <>{fallback}</>;

  const points: MapPoint[] = rows.flatMap((row) =>
    typeof row.lat === "number" && typeof row.lng === "number"
      ? [{ id: row.reference, lat: row.lat, lng: row.lng, title: row.name }]
      : [],
  );
  const showMap = hasKey && points.length > 0;
  const list = rows.slice(0, LIST_LIMIT);
  const current = rows.find((row) => row.reference === selected) ?? null;

  return (
    <section aria-labelledby="shops-map-title" data-testid="shops-map-section">
      {/* Phones: title and link share a line, the sentence runs below them; wider: the link sits beside both. */}
      <div className="mb-2.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 md:mb-3">
        <h2
          id="shops-map-title"
          className="text-base leading-tight font-extrabold text-ink md:text-xl"
        >
          {th("shopsTitle")}
        </h2>
        <p className="order-last col-span-2 text-sm text-body md:order-none md:col-span-1 md:col-start-1 md:mt-1">
          {th("shopsSubtitle", { place })}
        </p>
        <Link
          href="/shops"
          aria-describedby="shops-map-title"
          className="-my-2 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md text-sm font-semibold text-brand-blue hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none md:col-start-2 md:row-span-2 md:row-start-1 md:my-0 md:self-end"
        >
          {th("viewAllMap")}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>

      <div
        className={cn(
          "grid gap-3 md:gap-4",
          showMap && "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-stretch",
        )}
      >
        <ul
          aria-label={th("shopsListLabel")}
          className={cn("grid gap-2.5 md:gap-3", !showMap && "sm:grid-cols-2")}
        >
          {list.map((row) => (
            <li key={row.reference}>
              <ShopCard
                row={row}
                selected={showMap && row.reference === selected}
                onSelect={() => setSelected(row.reference)}
              />
            </li>
          ))}
        </ul>

        {showMap && (
          <div className="relative order-first h-52 overflow-hidden rounded-xl border border-line sm:h-80 lg:order-none lg:h-auto lg:min-h-[26rem]">
            <DirectoryMap
              points={points}
              selected={selected}
              onSelect={setSelected}
              className="absolute inset-0 rounded-none border-0"
            />
            {current && (
              <div className="absolute inset-x-3 top-3 hidden rounded-xl bg-panel p-3 shadow-lg ring-1 ring-line sm:right-auto sm:block sm:max-w-xs">
                <div className="flex items-start gap-3">
                  {current.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
                    <img
                      src={`/api/directory/logo/${current.reference}?v=${current.logo}`}
                      alt=""
                      width={36}
                      height={36}
                      className="size-9 shrink-0 rounded-lg border border-line bg-panel object-contain"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-blue text-white"
                    >
                      <Store className="size-[18px]" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ink">{current.name}</p>
                    <p className="text-xs text-body">
                      {[
                        current.distance_km !== undefined
                          ? th("away", { distance: current.distance_km })
                          : null,
                        current.has_hours
                          ? current.open_now
                            ? t("openNow")
                            : t("closedNow")
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 pl-12">
                  <ShopDirections row={current} className="min-h-9 px-0 text-brand-blue" />
                  <Link
                    href={detailHref("shop", current.reference)}
                    className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-brand-blue hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                  >
                    {th("viewShop")}
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function ShopCard({
  row,
  selected,
  onSelect,
}: {
  row: ShopRow;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useTranslations("directory");
  const th = useTranslations("directory.home");
  const tel = telHref(row.phone);
  const place = [row.area, row.city].filter(Boolean).join(", ");
  return (
    <article
      aria-labelledby={`${row.reference}-shop`}
      onMouseEnter={onSelect}
      onFocus={onSelect}
      className={cn(
        "rounded-xl border bg-panel p-3 transition-colors motion-reduce:transition-none md:px-4",
        selected
          ? "border-brand-blue ring-1 ring-brand-blue"
          : "border-line hover:border-[#c7d4ee]",
      )}
    >
      <div className="flex items-start gap-2.5">
        {/* S-UI1c: the shop's HCQ-approved logo; decorative (the name follows). */}
        {row.logo && (
          // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
          <img
            src={`/api/directory/logo/${row.reference}?v=${row.logo}`}
            alt=""
            width={32}
            height={32}
            loading="lazy"
            className="size-8 shrink-0 rounded-md border border-line bg-panel object-contain"
          />
        )}
        <h3
          id={`${row.reference}-shop`}
          className="min-w-0 flex-1 text-base leading-snug font-bold text-ink"
        >
          <Link
            href={detailHref("shop", row.reference)}
            className="hover:text-brand-blue focus-visible:underline focus-visible:outline-none"
          >
            {row.name}
          </Link>
        </h3>
      </div>
      <p className="mt-0.5 text-sm text-body">
        {[place || null, row.distance_km !== undefined ? `${row.distance_km} km` : null]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p
        className={cn(
          "mt-1 flex items-center gap-1.5 text-sm font-semibold",
          row.has_hours && row.open_now ? "text-green-ink" : "text-body",
        )}
      >
        {row.has_hours && row.open_now ? (
          <span aria-hidden="true" className="size-2 rounded-full bg-brand-green" />
        ) : (
          <Clock aria-hidden="true" className="size-3.5" />
        )}
        {row.has_hours ? (row.open_now ? t("openNow") : t("closedNow")) : t("hoursNotListed")}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-line pt-2.5 md:mt-3 md:gap-2 md:pt-3">
        {tel && (
          <a
            href={tel}
            aria-label={t("callName", { name: row.name })}
            className={cn(action, "bg-tint-blue text-deep-blue hover:bg-[#dbe7ff]")}
          >
            <Phone aria-hidden="true" className="size-4" />
            {t("call")}
          </a>
        )}
        <ShopDirections
          row={row}
          className={cn(action, "bg-tint-blue text-deep-blue hover:bg-[#dbe7ff]")}
        />
        <Link
          href={detailHref("shop", row.reference)}
          aria-describedby={`${row.reference}-shop`}
          className={cn(action, "text-brand-blue hover:bg-tint-blue-soft")}
        >
          {th("viewShop")}
        </Link>
      </div>
    </article>
  );
}

function ShopDirections({ row, className }: { row: ShopRow; className?: string }) {
  const t = useTranslations("directory");
  const href = directionsUrl({
    lat: row.lat,
    lng: row.lng,
    address: [row.area, row.city, row.pincode].filter(Boolean).join(", "),
  });
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("directionsName", { label: t("directions"), name: row.name })}
      className={cn(
        "inline-flex items-center gap-1.5 text-sm font-semibold hover:underline",
        className,
      )}
    >
      <Navigation aria-hidden="true" className="size-4" />
      {t("directions")}
    </a>
  );
}

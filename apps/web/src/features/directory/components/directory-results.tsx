"use client";

import { useMemo, useState, useTransition } from "react";
import { List, Map as MapIcon, Navigation } from "lucide-react";
import { useTranslations } from "next-intl";
import type { DirectoryCursor, DirectoryRow, DirectoryType } from "@acurexpress/db/directory";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { distanceKm, formatDistance } from "../distance";
import { DirectoryMap, type MapPoint } from "./directory-map";
import { ListingCard } from "./listing-card";

/**
 * List + map of one directory search (docs/specs/listing-l1-public-directory.md §6.1, §6.3). The list
 * is first; wide screens show the map beside it, phones switch between them. "Sort by distance" asks
 * the browser for the position, keeps it in memory only and sorts rows that have a confirmed pin.
 */
export function DirectoryResults({
  type,
  initialRows,
  initialNext,
  query,
  nonce,
  originPin = null,
}: {
  type: DirectoryType;
  initialRows: DirectoryRow[];
  initialNext: DirectoryCursor | null;
  query: Record<string, string>;
  nonce?: string;
  /** L1.1: rows came from "nearest" and carry distance_km from this PIN. */
  originPin?: string | null;
}) {
  const t = useTranslations("directory");
  const [rows, setRows] = useState(initialRows);
  const [next, setNext] = useState(initialNext);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [locError, setLocError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const withMap = type !== "independent_doctor";

  const points: MapPoint[] = useMemo(
    () =>
      rows.flatMap((row) =>
        typeof row.lat === "number" && typeof row.lng === "number"
          ? [{ id: row.reference, lat: row.lat, lng: row.lng, title: row.name }]
          : [],
      ),
    [rows],
  );
  const distances = useMemo(() => {
    const out = new Map<string, number>();
    if (here)
      for (const row of rows)
        if (typeof row.lat === "number" && typeof row.lng === "number")
          out.set(row.reference, distanceKm(here, { lat: row.lat, lng: row.lng }));
    return out;
  }, [here, rows]);
  const ordered = useMemo(() => {
    if (!here) return rows;
    return [...rows].sort(
      (a, b) => (distances.get(a.reference) ?? Infinity) - (distances.get(b.reference) ?? Infinity),
    );
  }, [rows, here, distances]);

  const sortByDistance = () => {
    setLocError(null);
    if (!("geolocation" in navigator)) {
      setLocError(t("locationUnsupported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => setHere({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => setLocError(t("locationDenied")),
      { maximumAge: 300_000, timeout: 10_000 },
    );
  };

  const loadMore = () =>
    start(async () => {
      if (!next) return;
      setLoadError(null);
      const params = new URLSearchParams({ ...query, type, after: JSON.stringify(next) });
      try {
        const response = await fetch(`/api/directory?${params.toString()}`);
        if (!response.ok) throw new Error("directory");
        const page = (await response.json()) as {
          rows: DirectoryRow[];
          next: DirectoryCursor | null;
        };
        setRows((current) => [...current, ...page.rows]);
        setNext(page.next);
      } catch {
        setLoadError(t("loadMoreError"));
      }
    });

  const list = (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-1 xl:grid-cols-2">
        {ordered.map((row) => {
          const km = distances.get(row.reference);
          return (
            <li key={row.reference}>
              <ListingCard
                row={row}
                selected={selected === row.reference}
                onSelect={() => setSelected(row.reference)}
                distance={
                  km !== undefined
                    ? formatDistance(km)
                    : row.distance_km !== undefined && originPin
                      ? t("fromPin", { distance: formatDistance(row.distance_km), pin: originPin })
                      : null
                }
              />
            </li>
          );
        })}
      </ul>
      {loadError && <InlineAlert>{loadError}</InlineAlert>}
      {next && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 self-center"
          disabled={loading}
          onClick={loadMore}
        >
          {loading ? t("loading") : t("loadMore")}
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {withMap && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 gap-2 max-sm:px-3 max-sm:text-sm"
            onClick={sortByDistance}
          >
            <Navigation aria-hidden="true" className="size-4" />
            {here ? t("sortedByDistance") : t("sortByDistance")}
          </Button>
          <div role="group" aria-label={t("viewLabel")} className="ml-auto flex gap-1 lg:hidden">
            {(["list", "map"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-semibold aria-pressed:border-brand-blue aria-pressed:bg-tint-blue aria-pressed:text-deep-blue"
              >
                {v === "list" ? (
                  <List aria-hidden="true" className="size-4" />
                ) : (
                  <MapIcon aria-hidden="true" className="size-4" />
                )}
                {v === "list" ? t("viewList") : t("viewMap")}
              </button>
            ))}
          </div>
        </div>
      )}
      {locError && <p className="text-sm text-body">{locError}</p>}
      {here && distances.size === 0 && <p className="text-sm text-body">{t("noDistances")}</p>}
      <div className={cn("grid gap-4", withMap && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        <div className={cn(withMap && view === "map" && "hidden lg:block")}>{list}</div>
        {withMap && (
          <div
            className={cn(
              "lg:sticky lg:top-20 lg:self-start",
              view === "list" && "hidden lg:block",
            )}
          >
            <DirectoryMap
              points={points}
              selected={selected}
              onSelect={setSelected}
              nonce={nonce}
              className="h-[60vh] lg:h-[70vh]"
            />
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { MapPinOff } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { loadMaps, type GMap, type GMarker, type MapsApi } from "@acurexpress/ui/maps";

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  title: string;
}

/**
 * The directory map (docs/specs/listing-l1-public-directory.md §6.1): one marker per confirmed pin, kept
 * in sync with the list through `selected` / `onSelect`. The list stays the accessible primary view; the
 * map is an enhancement and never shows or centres on the visitor's own position (§6.3).
 */
export function DirectoryMap({
  points,
  selected = null,
  onSelect,
  nonce,
  className,
}: {
  points: MapPoint[];
  selected?: string | null;
  onSelect?: (id: string) => void;
  nonce?: string;
  className?: string;
}) {
  const t = useTranslations("directory.map");
  const locale = useLocale();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GMap | null>(null);
  const api = useRef<MapsApi | null>(null);
  const markers = useRef<Map<string, GMarker>>(new Map());
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");
  const select = useRef(onSelect);
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let cancelled = false;
    void loadMaps({
      key: process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY,
      nonce,
      language: locale,
    }).then((maps) => {
      if (cancelled) return;
      if (!maps || !box.current) {
        setState("unavailable");
        return;
      }
      api.current = maps;
      map.current = new maps.Map(box.current, {
        center: { lat: 23.2599, lng: 77.4126 },
        zoom: 12,
        clickableIcons: false,
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: false,
      });
      setState("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [nonce, locale]);

  // Markers follow the points; the view fits them.
  useEffect(() => {
    const maps = api.current;
    const m = map.current;
    if (state !== "ready" || !maps || !m) return;
    for (const marker of markers.current.values()) marker.setMap(null);
    markers.current.clear();
    if (points.length === 0) return;
    const bounds = new maps.LatLngBounds();
    for (const point of points) {
      const marker = new maps.Marker({
        position: { lat: point.lat, lng: point.lng },
        map: m,
        title: point.title,
      });
      marker.addListener("click", () => select.current?.(point.id));
      markers.current.set(point.id, marker);
      bounds.extend({ lat: point.lat, lng: point.lng });
    }
    if (points.length === 1) {
      m.setCenter({ lat: points[0]!.lat, lng: points[0]!.lng });
      m.setZoom(15);
    } else {
      m.fitBounds(bounds, 48);
    }
  }, [points, state]);

  // The selected marker is fully opaque and on top; the others are dimmed.
  useEffect(() => {
    if (state !== "ready") return;
    for (const [id, marker] of markers.current) {
      const on = selected === null || id === selected;
      marker.setOpacity(on ? 1 : 0.55);
      marker.setZIndex(id === selected ? 10 : 1);
    }
    const point = points.find((p) => p.id === selected);
    if (point) map.current?.panTo({ lat: point.lat, lng: point.lng });
  }, [selected, points, state]);

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border border-line bg-tint-blue-soft",
        className,
      )}
    >
      <div
        ref={box}
        role="region"
        aria-label={t("label")}
        className={cn("size-full min-h-64", state !== "ready" && "invisible")}
      />
      {state !== "ready" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-body">
          {state === "unavailable" ? (
            <>
              <MapPinOff aria-hidden="true" className="size-6 text-muted" />
              <p>{t("unavailable")}</p>
            </>
          ) : (
            <p>{t("loading")}</p>
          )}
        </div>
      )}
      {state === "ready" && points.length === 0 && (
        <p className="absolute inset-x-3 bottom-3 rounded-md bg-panel/95 p-2 text-center text-sm text-body shadow-sm">
          {t("noPins")}
        </p>
      )}
    </div>
  );
}

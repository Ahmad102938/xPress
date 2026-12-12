"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { LocateFixed, MapPinOff, Wand2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import { loadMaps, type GMap, type GMarker, type LatLng, type MapsApi } from "@acurexpress/ui/maps";
import { locateFromAddress } from "../actions";

/**
 * Pin picker (docs/specs/listing-l2-partner-pins.md §4.1): a Google map with a draggable marker (click to
 * place), plus two ways that work without the map: "Use my current location" (browser, this device only)
 * and "Place pin from my address" (server lookup of the partner's own address). Reports every change.
 */
export function PinPicker({
  applicationId,
  value,
  onChange,
  nonce,
  disabled = false,
  suggestFromAddress = true,
}: {
  applicationId: string;
  /** C2b-3a: off when the address being placed is not the one on the application (a new address). */
  suggestFromAddress?: boolean;
  value: LatLng | null;
  onChange: (point: LatLng) => void;
  nonce?: string;
  disabled?: boolean;
}) {
  const t = useTranslations("mapLocation");
  const locale = useLocale();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GMap | null>(null);
  const marker = useRef<GMarker | null>(null);
  const api = useRef<MapsApi | null>(null);
  const change = useRef(onChange);
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    change.current = onChange;
  }, [onChange]);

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
        center: value ?? { lat: 22.9734, lng: 78.6569 },
        zoom: value ? 17 : 5,
        clickableIcons: false,
        streetViewControl: false,
        fullscreenControl: false,
      });
      if (!disabled)
        map.current.addListener("click", (e) => {
          if (e.latLng) change.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        });
      setState("ready");
    });
    return () => {
      cancelled = true;
    };
    // The map is created once; value changes move the marker below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, locale, disabled]);

  useEffect(() => {
    const maps = api.current;
    if (state !== "ready" || !maps || !map.current || !value) return;
    if (!marker.current) {
      marker.current = new maps.Marker({
        position: value,
        map: map.current,
        draggable: !disabled,
        title: t("markerTitle"),
      });
      marker.current.addListener("dragend", () => {
        const p = marker.current?.getPosition();
        if (p) change.current({ lat: p.lat(), lng: p.lng() });
      });
    } else {
      marker.current.setPosition(value);
    }
    map.current.panTo(value);
  }, [value, state, disabled, t]);

  const useDevice = () => {
    setError(null);
    if (!("geolocation" in navigator)) {
      setError(t("deviceUnsupported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        change.current({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        map.current?.setZoom(17);
      },
      () => setError(t("deviceDenied")),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  };

  const fromAddress = () =>
    start(async () => {
      setError(null);
      const result = await locateFromAddress({ applicationId });
      if (!result.ok) {
        setError(t(`errors.${result.error}`));
        return;
      }
      change.current({ lat: result.lat, lng: result.lng });
      map.current?.setZoom(17);
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="relative h-72 overflow-hidden rounded-lg border border-line bg-tint-blue-soft sm:h-80">
        <div ref={box} role="region" aria-label={t("mapLabel")} className="size-full" />
        {state !== "ready" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-body">
            {state === "unavailable" ? (
              <>
                <MapPinOff aria-hidden="true" className="size-6 text-muted" />
                <p>{t("mapUnavailable")}</p>
              </>
            ) : (
              <p>{t("loading")}</p>
            )}
          </div>
        )}
      </div>
      <p className="text-sm text-body" aria-live="polite">
        {value
          ? t("position", { lat: value.lat.toFixed(6), lng: value.lng.toFixed(6) })
          : t("noPin")}
      </p>
      {!disabled && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="min-h-11 gap-2" onClick={useDevice}>
            <LocateFixed aria-hidden="true" className="size-4" />
            {t("useDevice")}
          </Button>
          {suggestFromAddress && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 gap-2"
              disabled={pending}
              onClick={fromAddress}
            >
              <Wand2 aria-hidden="true" className="size-4" />
              {t("fromAddress")}
            </Button>
          )}
        </div>
      )}
      {error && <InlineAlert>{error}</InlineAlert>}
    </div>
  );
}

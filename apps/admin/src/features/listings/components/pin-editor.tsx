"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MapPinned, MapPinOff, Wand2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import { loadMaps, type GMap, type GMarker, type LatLng, type MapsApi } from "@acurexpress/ui/maps";
import { confirmPin, suggestPin } from "../actions";

/**
 * Pin editor (docs/specs/listing-l1-public-directory.md §5.1, L-2): "Suggest from address" geocodes the
 * current address (the database audits and caps it first), staff drag the marker or click the map, then
 * "Confirm pin" stores it for the address they saw (a changed address is refused as stale).
 */
export function PinEditor({
  applicationId,
  addressKey,
  initial,
  canDecide,
  nonce,
}: {
  applicationId: string;
  addressKey: string;
  initial: { lat: number; lng: number; state: "suggested" | "confirmed"; current: boolean } | null;
  canDecide: boolean;
  nonce?: string;
}) {
  const t = useTranslations("listings.pin");
  const tErr = useTranslations("listings.errors");
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GMap | null>(null);
  const marker = useRef<GMarker | null>(null);
  const api = useRef<MapsApi | null>(null);
  const [mapState, setMapState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [pos, setPos] = useState<LatLng | null>(
    initial ? { lat: initial.lat, lng: initial.lng } : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let cancelled = false;
    void loadMaps({
      key: process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY,
      nonce,
      language: "en",
    }).then((maps) => {
      if (cancelled) return;
      if (!maps || !box.current) {
        setMapState("unavailable");
        return;
      }
      api.current = maps;
      map.current = new maps.Map(box.current, {
        center: initial ? { lat: initial.lat, lng: initial.lng } : { lat: 23.2599, lng: 77.4126 },
        zoom: initial ? 17 : 5,
        clickableIcons: false,
        streetViewControl: false,
        mapTypeControl: true,
        fullscreenControl: false,
      });
      if (canDecide)
        map.current.addListener("click", (e) => {
          if (e.latLng) setPos({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        });
      setMapState("ready");
    });
    return () => {
      cancelled = true;
    };
    // The map is created once; later pin changes go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  useEffect(() => {
    const maps = api.current;
    if (mapState !== "ready" || !maps || !map.current) return;
    if (!pos) {
      marker.current?.setMap(null);
      marker.current = null;
      return;
    }
    if (!marker.current) {
      marker.current = new maps.Marker({
        position: pos,
        map: map.current,
        draggable: canDecide,
        title: t("markerTitle"),
      });
      marker.current.addListener("dragend", () => {
        const p = marker.current?.getPosition();
        if (p) setPos({ lat: p.lat(), lng: p.lng() });
      });
    } else {
      marker.current.setPosition(pos);
    }
    map.current.panTo(pos);
  }, [pos, mapState, canDecide, t]);

  const suggest = () =>
    start(async () => {
      setError(null);
      setMessage(null);
      const result = await suggestPin({ applicationId });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      setPos({ lat: result.lat, lng: result.lng });
      map.current?.setZoom(17);
      setMessage(t("suggested"));
      router.refresh();
    });

  const confirm = () =>
    start(async () => {
      if (!pos) return;
      setError(null);
      setMessage(null);
      const result = await confirmPin({ applicationId, lat: pos.lat, lng: pos.lng, addressKey });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      setMessage(t("confirmed"));
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="relative h-80 overflow-hidden rounded-lg border border-line bg-tint-blue-soft sm:h-96">
        <div ref={box} role="region" aria-label={t("mapLabel")} className="size-full" />
        {mapState !== "ready" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-body">
            {mapState === "unavailable" ? (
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
        {pos ? t("position", { lat: pos.lat.toFixed(6), lng: pos.lng.toFixed(6) }) : t("noPin")}
        {initial && !initial.current ? ` ${t("staleNote")}` : ""}
      </p>
      {canDecide && (
        <>
          <p className="text-sm text-body">{t("help")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 gap-2"
              disabled={pending}
              onClick={suggest}
            >
              <Wand2 aria-hidden="true" className="size-4" />
              {t("suggest")}
            </Button>
            <Button
              type="button"
              className="min-h-11 gap-2"
              disabled={pending || !pos}
              onClick={confirm}
            >
              <MapPinned aria-hidden="true" className="size-4" />
              {t("confirm")}
            </Button>
          </div>
        </>
      )}
      {message && (
        <p role="status" className="text-sm font-semibold text-green-ink">
          {message}
        </p>
      )}
      {error && <InlineAlert>{error}</InlineAlert>}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CircleCheck, Clock, MapPinned, MapPinOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { loadMaps, type GMap, type GMarker, type LatLng, type MapsApi } from "@acurexpress/ui/maps";
import { card, textLink } from "@/lib/ui";
import { confirmApplicationLocation } from "../actions";

/**
 * Application "Map location" (docs/specs/listing-l2-partner-pins.md §4.2, L2-2): the partner's pin beside
 * the address; staff drag it if needed (or click to place one) and confirm. Approval needs a confirmed pin.
 */
export function LocationCard({
  applicationId,
  address,
  location,
  canConfirm,
  pendingRequest = null,
  nonce,
}: {
  applicationId: string;
  address: string;
  location: {
    lat: number;
    lng: number;
    confirmed_at: string | null;
    confirmed_by_name: string | null;
  } | null;
  canConfirm: boolean;
  /** A pending partner pin change (L2 §4.2): decided on its own page, so only linked here. */
  pendingRequest?: { id: string; createdAt: string } | null;
  nonce?: string;
}) {
  const t = useTranslations("review.location");
  const tErr = useTranslations("review.errors");
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GMap | null>(null);
  const marker = useRef<GMarker | null>(null);
  const api = useRef<MapsApi | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [pos, setPos] = useState<LatLng | null>(
    location ? { lat: location.lat, lng: location.lng } : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const moved =
    location !== null && pos !== null && (pos.lat !== location.lat || pos.lng !== location.lng);
  const confirmed = Boolean(location?.confirmed_at) && !moved;

  useEffect(() => {
    let cancelled = false;
    void loadMaps({
      key: process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY,
      nonce,
      language: "en",
    }).then((maps) => {
      if (cancelled) return;
      if (!maps || !box.current) {
        setState("unavailable");
        return;
      }
      api.current = maps;
      map.current = new maps.Map(box.current, {
        center: location
          ? { lat: location.lat, lng: location.lng }
          : { lat: 22.9734, lng: 78.6569 },
        zoom: location ? 17 : 5,
        clickableIcons: false,
        streetViewControl: false,
        fullscreenControl: false,
      });
      if (canConfirm)
        map.current.addListener("click", (e) => {
          if (e.latLng) setPos({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        });
      setState("ready");
    });
    return () => {
      cancelled = true;
    };
    // Created once; pin changes move the marker below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  useEffect(() => {
    const maps = api.current;
    if (state !== "ready" || !maps || !map.current || !pos) return;
    if (!marker.current) {
      marker.current = new maps.Marker({
        position: pos,
        map: map.current,
        draggable: canConfirm,
        title: t("marker"),
      });
      marker.current.addListener("dragend", () => {
        const p = marker.current?.getPosition();
        if (p) setPos({ lat: p.lat(), lng: p.lng() });
      });
    } else {
      marker.current.setPosition(pos);
    }
  }, [pos, state, canConfirm, t]);

  const confirm = () =>
    start(async () => {
      if (!pos) return;
      setError(null);
      const result = await confirmApplicationLocation({ applicationId, ...pos });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      router.refresh();
    });

  return (
    <section aria-labelledby="location-title" className={cn(card, "p-5 sm:p-6")}>
      <h2 id="location-title" className="flex items-center gap-2 text-lg font-bold">
        <MapPinned aria-hidden="true" className="size-5 text-brand-blue" />
        {t("title")}
      </h2>
      <p className="mt-1 text-sm text-body">
        <span className="font-semibold text-ink">{t("address")}: </span>
        {address || "—"}
      </p>
      <p
        className={cn(
          "mt-1 inline-flex items-center gap-1.5 text-sm font-semibold",
          confirmed ? "text-green-ink" : "text-warning",
        )}
      >
        {confirmed && <CircleCheck aria-hidden="true" className="size-4" />}
        {confirmed
          ? t("confirmedBy", { name: location?.confirmed_by_name ?? "HCQ" })
          : location
            ? t("partnerPin")
            : pendingRequest
              ? t("noPinYet")
              : canConfirm
                ? t("noPin")
                : t("noPinReadOnly")}
      </p>
      {pendingRequest && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-tint-blue-soft px-3 py-2 text-sm text-ink ring-1 ring-line">
          <Clock aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />
          <span className="min-w-0 flex-1">
            {t("pendingRequest", {
              date: new Date(pendingRequest.createdAt).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              }),
            })}
          </span>
          <Link href={`/listings/requests/${pendingRequest.id}`} className={textLink}>
            {t("reviewRequest")}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      )}
      <div className="relative mt-3 h-72 overflow-hidden rounded-lg border border-line bg-tint-blue-soft">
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
      <p className="mt-2 text-sm text-body" aria-live="polite">
        {pos ? t("position", { lat: pos.lat.toFixed(6), lng: pos.lng.toFixed(6) }) : ""}
      </p>
      {canConfirm && (
        <Button
          type="button"
          className="mt-2 min-h-11 gap-2"
          disabled={pending || !pos || confirmed}
          onClick={confirm}
        >
          <CircleCheck aria-hidden="true" className="size-4" />
          {t("confirm")}
        </Button>
      )}
      {error && <InlineAlert className="mt-2">{error}</InlineAlert>}
    </section>
  );
}

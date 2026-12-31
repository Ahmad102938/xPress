"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { distanceKm, formatDistance } from "../distance";

let position: Promise<{ lat: number; lng: number } | null> | null = null;

/** The device's position, only when the visitor already allowed it: this page never asks. */
async function here(): Promise<{ lat: number; lng: number } | null> {
  try {
    const status = await navigator.permissions.query({ name: "geolocation" });
    if (status.state !== "granted") return null;
    return await new Promise((resolve) =>
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => resolve(null),
        { maximumAge: 600_000, timeout: 10_000 },
      ),
    );
  } catch {
    return null;
  }
}

/** " · 1.4 km away", worked out on the device; the position is never sent anywhere. Nothing when it is not known. */
export function DistanceAway({ lat, lng }: { lat: number; lng: number }) {
  const t = useTranslations("directory.doctor");
  const [km, setKm] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    position ??= here();
    void position.then((from) => {
      if (live && from) setKm(distanceKm(from, { lat, lng }));
    });
    return () => {
      live = false;
    };
  }, [lat, lng]);
  return km === null ? null : (
    <span className="whitespace-nowrap"> · {t("away", { distance: formatDistance(km) })}</span>
  );
}

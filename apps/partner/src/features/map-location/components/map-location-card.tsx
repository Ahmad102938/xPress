"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import type { LatLng } from "@acurexpress/ui/maps";
import { saveApplicationLocation } from "../actions";
import { PinPicker } from "./pin-picker";

/**
 * Registration "Map location" step (docs/specs/listing-l2-partner-pins.md §4.1, L2-1): shops and clinics
 * place their pin at the exact entrance before submitting. HCQ confirms it during review; the pin is never
 * public until then.
 */
export function MapLocationCard({
  applicationId,
  initial,
  confirmed,
  nonce,
}: {
  applicationId: string;
  initial: LatLng | null;
  confirmed: boolean;
  nonce?: string;
}) {
  const t = useTranslations("mapLocation");
  const router = useRouter();
  const [value, setValue] = useState<LatLng | null>(initial);
  const [saved, setSaved] = useState<LatLng | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dirty =
    value !== null && (saved === null || value.lat !== saved.lat || value.lng !== saved.lng);

  const save = () =>
    start(async () => {
      if (!value) return;
      setError(null);
      setMessage(null);
      const result = await saveApplicationLocation({ applicationId, ...value });
      if (!result.ok) {
        setError(t(`errors.${result.error}`));
        return;
      }
      setSaved(value);
      setMessage(t("saved"));
      router.refresh();
    });

  return (
    <section
      id="map-location"
      aria-labelledby="map-location-title"
      className="panel mt-4 scroll-mt-24 p-4 md:mt-6 md:p-5"
    >
      <h2 id="map-location-title" className="flex items-center gap-2 text-lg font-bold text-ink">
        <MapPin aria-hidden="true" className="size-5 text-brand-blue" />
        {t("title")}
      </h2>
      <p className="mt-1 text-sm text-body">{t("intro")}</p>
      {confirmed && !dirty && (
        <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-green-ink">
          <CircleCheck aria-hidden="true" className="size-4" />
          {t("confirmedByHcq")}
        </p>
      )}
      <div className="mt-3">
        <PinPicker applicationId={applicationId} value={value} onChange={setValue} nonce={nonce} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" className="min-h-11" disabled={!dirty || pending} onClick={save}>
          {pending ? t("saving") : t("save")}
        </Button>
        {!saved && <span className="text-sm text-warning">{t("required")}</span>}
      </div>
      {message && (
        <p role="status" className="mt-2 text-sm font-semibold text-green-ink">
          {message}
        </p>
      )}
      {error && <InlineAlert className="mt-2">{error}</InlineAlert>}
    </section>
  );
}

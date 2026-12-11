"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MapPinOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import { loadMaps } from "@acurexpress/ui/maps";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { decideLocationRequest } from "../actions";

type Pin = { lat: number; lng: number };

/** Old and new pin on one map, then Approve / Reject with a reason (L2 §4.2). */
export function RequestDecision({
  requestId,
  oldPin,
  newPin,
  canDecide,
  reasonMinChars,
  nonce,
}: {
  requestId: string;
  oldPin: Pin | null;
  newPin: Pin;
  canDecide: boolean;
  reasonMinChars: number;
  nonce?: string;
}) {
  const t = useTranslations("listings.requests");
  const tErr = useTranslations("listings.errors");
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [error, setError] = useState<string | null>(null);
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
        setState("unavailable");
        return;
      }
      const map = new maps.Map(box.current, {
        center: newPin,
        zoom: 17,
        streetViewControl: false,
        fullscreenControl: false,
      });
      const bounds = new maps.LatLngBounds();
      new maps.Marker({ position: newPin, map, title: t("newPin"), label: "N" });
      bounds.extend(newPin);
      if (oldPin) {
        new maps.Marker({ position: oldPin, map, title: t("oldPin"), label: "O", opacity: 0.6 });
        bounds.extend(oldPin);
        map.fitBounds(bounds, 64);
      }
      setState("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [nonce, newPin, oldPin, t]);

  const decide = (decision: "approve" | "reject", reason: string, close: () => void) =>
    start(async () => {
      setError(null);
      const result = await decideLocationRequest({ requestId, decision, reason });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      close();
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="relative h-80 overflow-hidden rounded-lg border border-line bg-tint-blue-soft">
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
      <p className="text-sm text-body">{t("legend")}</p>
      {canDecide && (
        <div className="flex flex-wrap gap-2">
          <ConfirmDialog
            trigger={
              <Button type="button" className="min-h-11">
                {t("approve")}
              </Button>
            }
            title={t("approveTitle")}
            body={t("approveBody")}
            confirmLabel={t("approve")}
            pending={pending}
            error={error}
            onConfirm={(reason, close) => decide("approve", reason, close)}
          />
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline" className="min-h-11 border-error text-error">
                {t("reject")}
              </Button>
            }
            title={t("rejectTitle")}
            body={t("rejectBody")}
            confirmLabel={t("reject")}
            reasonMinChars={reasonMinChars}
            pending={pending}
            error={error}
            onConfirm={(reason, close) => decide("reject", reason, close)}
          />
        </div>
      )}
      {error && <InlineAlert>{error}</InlineAlert>}
    </div>
  );
}

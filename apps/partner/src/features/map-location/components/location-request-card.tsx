"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MapPin, MoveRight } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import type { LatLng } from "@acurexpress/ui/maps";
import { requestLocationChange, withdrawLocationRequest } from "../actions";
import { PinPicker } from "./pin-picker";

export interface LocationState {
  application_id: string;
  address: string | null;
  address_key: string | null;
  pin: LatLng | null;
  requests: {
    id: string;
    lat: number;
    lng: number;
    reason: string;
    status: "pending" | "approved" | "rejected" | "withdrawn";
    decision_reason: string | null;
    created_at: string;
  }[];
}

/**
 * Approved shop or clinic: the public map pin and "Move my pin" (docs/specs/listing-l2-partner-pins.md
 * §3.1, L2-3). A move is a request: HCQ approves or rejects it; the current pin stays until approved.
 */
export function LocationRequestCard({
  state,
  nonce,
  embedded = false,
}: {
  state: LocationState;
  nonce?: string;
  /** S-UI1: rendered inside the shop profile's Address section, with the read-only map of the pin. */
  embedded?: boolean;
}) {
  const t = useTranslations("mapLocation");
  const format = useFormatter();
  const router = useRouter();
  const [moving, setMoving] = useState(false);
  const [value, setValue] = useState<LatLng | null>(state.pin);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = state.requests.find((r) => r.status === "pending");
  const last = state.requests.find((r) => r.status !== "pending");

  const send = () =>
    start(async () => {
      if (!value) return;
      setError(null);
      const result = await requestLocationChange({
        applicationId: state.application_id,
        ...value,
        reason,
        addressKey: state.address_key ?? "",
      });
      if (!result.ok) {
        setError(t(`errors.${result.error}`));
        return;
      }
      setMoving(false);
      setReason("");
      setMessage(t("requestSent"));
      router.refresh();
    });

  const withdraw = (id: string) =>
    start(async () => {
      setError(null);
      const result = await withdrawLocationRequest({ requestId: id });
      if (!result.ok) {
        setError(t(`errors.${result.error}`));
        return;
      }
      setMessage(t("requestWithdrawn"));
      router.refresh();
    });

  return (
    <section
      aria-labelledby="pin-card-title"
      className={embedded ? "border-t border-line pt-3 md:pt-4" : "panel p-4 md:p-5"}
    >
      {embedded ? (
        <h3 id="pin-card-title" className="flex items-center gap-2 text-sm font-semibold text-ink">
          <MapPin aria-hidden="true" className="size-4 text-brand-blue" />
          {t("cardTitle")}
        </h3>
      ) : (
        <h2 id="pin-card-title" className="flex items-center gap-2 text-lg font-bold text-ink">
          <MapPin aria-hidden="true" className="size-5 text-brand-blue" />
          {t("cardTitle")}
        </h2>
      )}
      <p className="mt-1 text-sm text-body">{state.pin ? t("onMap") : t("notOnMap")}</p>
      {!embedded && state.address && <p className="mt-1 text-sm text-ink">{state.address}</p>}
      {embedded && state.pin && !moving && (
        <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-line">
          <PinPicker
            applicationId={state.application_id}
            value={state.pin}
            onChange={() => {}}
            nonce={nonce}
            disabled
          />
        </div>
      )}
      {open ? (
        <div className="mt-3 rounded-lg bg-tint-blue-soft p-3 text-sm">
          <p className="font-semibold text-ink">{t("pendingTitle")}</p>
          <p className="text-body">
            {t("pendingBody", {
              date: format.dateTime(new Date(open.created_at), { dateStyle: "medium" }),
            })}
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-2 min-h-11"
            disabled={pending}
            onClick={() => withdraw(open.id)}
          >
            {t("withdraw")}
          </Button>
        </div>
      ) : last?.status === "rejected" ? (
        <p className="mt-3 rounded-lg bg-tint-cream p-3 text-sm text-ink">
          {t("lastRejected", { reason: last.decision_reason ?? "" })}
        </p>
      ) : last?.status === "approved" ? (
        <p className="mt-3 text-sm text-green-ink">{t("lastApproved")}</p>
      ) : null}
      {!open && !moving && (
        <Button
          type="button"
          variant="outline"
          className="mt-3 min-h-11 gap-2"
          onClick={() => setMoving(true)}
        >
          <MoveRight aria-hidden="true" className="size-4" />
          {t("move")}
        </Button>
      )}
      {moving && (
        <div className="mt-3 flex flex-col gap-3">
          <PinPicker
            applicationId={state.application_id}
            value={value}
            onChange={setValue}
            nonce={nonce}
          />
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            {t("reasonLabel")}
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={2}
              className="rounded-md border border-line p-2 font-normal"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="min-h-11"
              disabled={pending || !value || reason.trim().length < 1}
              onClick={send}
            >
              {t("sendRequest")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={() => setMoving(false)}
            >
              {t("cancel")}
            </Button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" className="mt-2 text-sm font-semibold text-green-ink">
          {message}
        </p>
      )}
      {error && <InlineAlert className="mt-2">{error}</InlineAlert>}
    </section>
  );
}

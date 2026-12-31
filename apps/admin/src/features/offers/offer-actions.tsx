"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/features/staff/components/confirm-dialog";
import { primaryButton, secondaryButton } from "@/lib/ui";
import {
  copyOffer,
  decideOffer,
  setOffersOpen,
  setOfferState,
  submitOffer,
  type OfferStateAction,
} from "./actions";
import type { OfferErrorKey, OfferForm, OfferState } from "./model";

type Result = { ok: boolean; error?: OfferErrorKey; field?: keyof OfferForm };
type Key = "start" | "approve" | "reject" | OfferStateAction;

/** The buttons an offer's state allows. Each opens a dialog that says what happens; the database decides. */
export function OfferActions({
  id,
  version,
  state,
  canDecide,
  reasonMinChars,
  terms,
}: {
  id: string;
  version: number;
  state: OfferState;
  canDecide: boolean;
  reasonMinChars: number;
  /** The saved terms, repeated before they become final. */
  terms: string;
}) {
  const t = useTranslations("offers");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ on: Key; text: string } | null>(null);
  const sending = useRef(false);
  const run =
    (on: Key, call: (reason: string) => Promise<Result>) => (reason: string, close: () => void) => {
      if (sending.current) return;
      sending.current = true;
      setError(null);
      start(async () => {
        try {
          const r = await call(reason);
          if (r.ok) {
            close();
            router.refresh();
          } else
            setError({
              on,
              text: r.field
                ? t("errors.field", { field: t(`form.${r.field}`) })
                : t(`errors.${r.error ?? "unavailable"}`),
            });
        } catch {
          setError({ on, text: t("errors.unavailable") });
        } finally {
          sending.current = false;
        }
      });
    };
  const item = { id, version };
  const button = (key: Key, call: (reason: string) => Promise<Result>, main = false) => (
    <ConfirmDialog
      key={key}
      trigger={
        <button type="button" className={main ? primaryButton : secondaryButton}>
          {t(`act.${key}.label`)}
        </button>
      }
      title={t(`act.${key}.title`)}
      body={t(`act.${key}.body`, { terms })}
      confirmLabel={t(`act.${key}.label`)}
      {...(key === "reject" ? { reasonMinChars } : {})}
      pending={pending}
      error={error?.on === key ? error.text : null}
      onConfirm={run(key, call)}
    />
  );
  const change = (action: OfferStateAction, main = false) =>
    button(action, () => setOfferState({ ...item, action }), main);
  return (
    <div className="flex flex-wrap gap-2">
      {state === "draft" && button("start", () => submitOffer(item), true)}
      {state === "waiting" && canDecide && (
        <>
          {button("approve", () => decideOffer({ ...item, decision: "approve" }), true)}
          {button("reject", (reason) => decideOffer({ ...item, decision: "reject", reason }))}
        </>
      )}
      {state === "waiting" && change("withdraw")}
      {state === "active" && change("pause", true)}
      {state === "paused" && change("resume", true)}
      {(state === "active" || state === "paused") && change("end")}
      {state === "draft" && change("discard")}
      <CopyButton id={id} />
    </div>
  );
}

function CopyButton({ id }: { id: string }) {
  const t = useTranslations("offers");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        className={secondaryButton}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await copyOffer({ id }).catch(() => null);
            if (r?.ok) router.push(`/offers/${r.id}`);
            else setFailed(true);
          })
        }
      >
        {t("copy")}
      </button>
      {failed && (
        <p role="alert" className="basis-full text-sm font-semibold text-error">
          {t("errors.unavailable")}
        </p>
      )}
    </>
  );
}

/** The database switch for every offer at once. */
export function OffersSwitch({ open, flagOn }: { open: boolean; flagOn: boolean }) {
  const t = useTranslations("offers");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!open && !flagOn)
    return <p className="text-sm font-semibold text-ink">{t("switch.locked")}</p>;
  const k = open ? "close" : "open";
  return (
    <ConfirmDialog
      trigger={
        <button type="button" className={open ? secondaryButton : primaryButton}>
          {t(`switch.${k}`)}
        </button>
      }
      title={t(`switch.${k}Title`)}
      body={t(`switch.${k}Body`)}
      confirmLabel={t(`switch.${k}`)}
      pending={pending}
      error={error}
      onConfirm={(_r, close) =>
        start(async () => {
          const r = await setOffersOpen({ open: !open }).catch(() => null);
          if (!r?.ok) return setError(t(`errors.${r?.error ?? "unavailable"}`));
          setError(null);
          close();
          router.refresh();
        })
      }
    />
  );
}

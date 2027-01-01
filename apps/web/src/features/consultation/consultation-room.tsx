"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { CheckCircle2, Clock } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  createConsultationClient,
  type ConsultationClient,
  type ConsultationState,
} from "@acurexpress/api-contract";
import { Button, InlineAlert } from "@acurexpress/ui";
import { useConsultation, useConsultationChat } from "@acurexpress/video/hooks";
import { ChatHistory, MediaPreview, WaitingRoom } from "@acurexpress/video/preview";
import { AUTH_CHANNEL } from "@/features/session/clear-client-state";
import { Link } from "@/i18n/navigation";

const CallStage = dynamic(() => import("@acurexpress/video/react").then((m) => m.CallStage), {
  ssr: false,
  loading: () => <div aria-busy="true" className="aspect-video w-full rounded-xl bg-navy" />,
});

const api = createConsultationClient({ fetch: (url, init) => fetch(url, init) });

/** Someone in a call rarely touches the screen: tell the idle sign-out they are here. */
function useStayActive(active: boolean) {
  useEffect(() => {
    if (!active || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(AUTH_CHANNEL);
    const timer = setInterval(() => channel.postMessage("activity"), 60_000);
    return () => {
      clearInterval(timer);
      channel.close();
    };
  }, [active]);
}

/** VID1 §8.1: the patient's consultation: check, waiting room, call, ended. The server decides every step. */
export function ConsultationRoom({
  initial,
  client = api,
}: {
  initial: ConsultationState;
  client?: ConsultationClient;
}) {
  const t = useTranslations("consultation");
  const format = useFormatter();
  const c = useConsultation({ client, initial, side: "patient" });
  const chat = useConsultationChat({
    client,
    id: initial.id,
    side: "patient",
    mode: c.phase === "call" ? "live" : c.phase === "ended" ? "once" : "off",
  });
  /** null: not checked yet. */
  const [camera, setCamera] = useState<boolean | null>(null);
  useStayActive(c.phase === "waiting" || c.phase === "call");

  const { state } = c;
  const time = (iso: string) =>
    format.dateTime(new Date(iso), { timeStyle: "short", timeZone: "Asia/Kolkata" });
  const before = c.phase === "lobby" || c.phase === "waiting" || c.phase === "left";

  return (
    <div className="grid gap-4">
      {before && <InlineAlert variant="warning">{t("emergency")}</InlineAlert>}

      {c.phase === "lobby" && (
        <div className="panel grid gap-4 border border-line p-4 md:p-6">
          <MediaPreview onChecked={setCamera} />
          <div className="grid gap-2 border-t border-line pt-4">
            {state.blocked === "too_early" ? (
              <p className="flex items-center gap-2 text-sm text-ink">
                <Clock aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />
                {t("opensAt", { time: time(state.opensAt) })}
              </p>
            ) : (
              state.blocked && (
                <InlineAlert variant="error">{t(`errors.${state.blocked}`)}</InlineAlert>
              )
            )}
            <Button
              type="button"
              onClick={() => void c.join()}
              disabled={c.busy || state.blocked !== null}
              className="min-h-11 justify-self-start"
            >
              {t("joinWaitingRoom")}
            </Button>
          </div>
        </div>
      )}

      {c.phase === "waiting" && (
        <WaitingRoom
          peer={state.doctor}
          time={format.dateTime(new Date(state.startsAt), {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Asia/Kolkata",
          })}
          checked={camera !== null}
          onChecked={setCamera}
          onLeave={c.leave}
        />
      )}

      {c.phase === "call" && c.pass && (
        <CallStage
          // A new pass starts a new connection.
          key={c.pass.token}
          pass={c.pass}
          camera={camera ?? true}
          side="patient"
          chat={chat.available ? chat : undefined}
          peerName={state.doctor.name}
          onCheckIn={c.checkIn}
          onLeave={c.leave}
          onClosed={c.closed}
          onRetry={() => void c.join()}
        />
      )}

      {c.phase === "left" && (
        <div role="status" className="panel grid gap-3 border border-line p-4 md:p-6">
          <p className="text-base font-bold text-ink">{t("left.title")}</p>
          <p className="text-sm text-body">{t("left.body")}</p>
          <Button
            type="button"
            onClick={() => void c.join()}
            disabled={c.busy}
            className="min-h-11 justify-self-start"
          >
            {t("left.rejoin")}
          </Button>
        </div>
      )}

      {c.phase === "ended" && (
        <div role="status" className="panel grid gap-3 border border-line p-4 md:p-6">
          <p className="flex items-center gap-2 text-base font-bold text-ink">
            <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
            {t(state.status === "cancelled" ? "cancelled" : "ended.title")}
          </p>
          <p className="text-sm text-body">{t("ended.body")}</p>
          <div className="flex flex-wrap gap-x-4">
            <Link
              href="/appointments"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
            >
              {t("back")}
            </Link>
            <Link
              href="/support"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
            >
              {t("ended.support")}
            </Link>
          </div>
        </div>
      )}

      {c.phase === "ended" && (
        <ChatHistory messages={chat.messages} side="patient" peerName={state.doctor.name} />
      )}

      {c.error && c.phase !== "ended" && (
        <InlineAlert variant="error">{t(`errors.${c.error}`)}</InlineAlert>
      )}
    </div>
  );
}

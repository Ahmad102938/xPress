"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { CheckCircle2, Clock, UserCheck } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  createConsultationClient,
  type ConsultationClient,
  type ConsultationState,
} from "@acurexpress/api-contract";
import { Button, InlineAlert } from "@acurexpress/ui";
import { useConsultation, useConsultationChat } from "@acurexpress/video/hooks";
import { ChatHistory, MediaPreview } from "@acurexpress/video/preview";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Link } from "@/i18n/navigation";

const CallStage = dynamic(() => import("@acurexpress/video/react").then((m) => m.CallStage), {
  ssr: false,
  loading: () => <div aria-busy="true" className="aspect-video w-full rounded-xl bg-navy" />,
});

const api = createConsultationClient({ fetch: (url, init) => fetch(url, init) });

/** VID1 §8.1: the doctor's consultation: start, admit the waiting patient, end for both. The server decides every step. */
export function ConsultationRoom({
  initial,
  backHref,
  client = api,
}: {
  initial: ConsultationState;
  backHref: string;
  client?: ConsultationClient;
}) {
  const t = useTranslations("portal.consultation");
  const format = useFormatter();
  const c = useConsultation({ client, initial, side: "doctor" });
  const [camera, setCamera] = useState(true);

  const { state } = c;
  const chat = useConsultationChat({
    client,
    id: initial.id,
    side: "doctor",
    // Nobody can read along before the patient is admitted.
    mode: c.phase === "call" && state.admitted ? "live" : c.phase === "ended" ? "once" : "off",
  });
  const time = (iso: string) =>
    format.dateTime(new Date(iso), { timeStyle: "short", timeZone: "Asia/Kolkata" });
  const waiting = state.patientWaiting && !state.admitted && c.phase !== "ended";

  const endForBoth = (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" disabled={c.busy}>
          {t("end")}
        </Button>
      }
      title={t("endTitle")}
      description={t("endBody")}
      confirmLabel={t("end")}
      onConfirm={async () => {
        await c.end();
        return true;
      }}
    />
  );

  return (
    <div className="grid gap-4">
      <div role="status" className="empty:hidden">
        {waiting && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-blue bg-tint-blue-soft p-3">
            <p className="min-w-0 flex-1 basis-48 text-sm font-semibold break-words text-ink">
              {t("patientWaiting", { name: state.patientName })}
              {c.phase !== "call" && (
                <span className="block font-normal text-body">{t("startFirst")}</span>
              )}
            </p>
            {c.phase === "call" && (
              <Button
                type="button"
                onClick={() => void c.admit()}
                disabled={c.busy}
                className="min-h-11"
              >
                <UserCheck aria-hidden="true" className="size-4" />
                {t("admit")}
              </Button>
            )}
          </div>
        )}
      </div>

      {c.phase === "lobby" && (
        <div className="panel grid gap-4 bg-panel p-4 md:p-6">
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
              {t("start")}
            </Button>
          </div>
        </div>
      )}

      {c.phase === "call" && c.pass && (
        <CallStage
          // A new pass starts a new connection.
          key={c.pass.token}
          pass={c.pass}
          camera={camera}
          peerName={state.patientName}
          side="doctor"
          chat={state.admitted && chat.available ? chat : undefined}
          onCheckIn={c.checkIn}
          onLeave={c.leave}
          onClosed={c.closed}
          onRetry={() => void c.join()}
        >
          {state.canEnd && endForBoth}
        </CallStage>
      )}

      {c.phase === "left" && (
        <div role="status" className="panel grid gap-3 bg-panel p-4 md:p-6">
          <p className="text-base font-bold text-ink">{t("left.title")}</p>
          <p className="text-sm text-body">{t("left.body")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => void c.join()}
              disabled={c.busy}
              className="min-h-11"
            >
              {t("left.rejoin")}
            </Button>
            {state.canEnd && endForBoth}
          </div>
        </div>
      )}

      {c.phase === "ended" && (
        <div role="status" className="panel grid gap-2 bg-panel p-4 md:p-6">
          <p className="flex items-center gap-2 text-base font-bold text-ink">
            <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
            {t(state.status === "cancelled" ? "cancelled" : "endedTitle")}
          </p>
          {state.status !== "cancelled" && (
            <p className="text-sm text-body">{t(`result.${state.result ?? "pending"}`)}</p>
          )}
          <Link
            href={backHref}
            className="inline-flex min-h-11 items-center justify-self-start text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
          >
            {t("back")}
          </Link>
        </div>
      )}

      {c.phase === "ended" && (
        <ChatHistory messages={chat.messages} side="doctor" peerName={state.patientName} />
      )}

      {c.error && c.phase !== "ended" && (
        <InlineAlert variant="error">{t(`errors.${c.error}`)}</InlineAlert>
      )}
    </div>
  );
}

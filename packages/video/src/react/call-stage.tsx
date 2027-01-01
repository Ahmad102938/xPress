"use client";

import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  StartAudio,
  useConnectionState,
  useLocalParticipant,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
  VideoTrack,
} from "@livekit/components-react";
import { ConnectionState, DisconnectReason, Track } from "livekit-client";
import { Mic, MicOff, PhoneOff, User, Video, VideoOff } from "lucide-react";
import { useTranslations } from "next-intl";
import type { CheckInRequest } from "@acurexpress/api-contract";
import { Button, InlineAlert } from "@acurexpress/ui";
import { CHECK_IN_SECONDS } from "..";

export interface CallStageProps {
  pass: { url: string; token: string };
  /** The other person's name, from our own database; the provider never sees it. */
  peerName: string;
  /** Start with the camera on. */
  camera?: boolean;
  onCheckIn: (input: CheckInRequest) => Promise<void>;
  /** This person pressed Leave. */
  onLeave: () => void;
  /** The room was closed by the server. */
  onClosed: () => void;
  /** Connect again (a new pass is needed when the first one is used up). */
  onRetry: () => void;
  /** Extra controls: the doctor's Admit and End. */
  children?: ReactNode;
}

type Stopped = "failed" | "elsewhere" | null;

/** One-to-one video call: the other person large, ourselves small, three buttons. */
export function CallStage(props: CallStageProps) {
  const { pass, camera = true, onLeave, onClosed, onRetry } = props;
  const t = useTranslations("videoCall");
  const [stopped, setStopped] = useState<Stopped>(null);
  const [blocked, setBlocked] = useState(false);

  if (stopped)
    return (
      <div className="grid gap-3">
        <InlineAlert variant="error">{t(stopped)}</InlineAlert>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onRetry} className="min-h-11">
            {t("tryAgain")}
          </Button>
          <Button type="button" variant="outline" onClick={onLeave} className="min-h-11">
            {t("leave")}
          </Button>
        </div>
      </div>
    );

  return (
    <LiveKitRoom
      serverUrl={pass.url}
      token={pass.token}
      connect
      audio
      video={camera}
      options={{ adaptiveStream: true, dynacast: true }}
      onError={() => setStopped((s) => s ?? "failed")}
      onMediaDeviceFailure={() => setBlocked(true)}
      onDisconnected={(reason) => {
        // Our own Leave (or this screen going away) is not news.
        if (reason === DisconnectReason.CLIENT_INITIATED) return;
        if (
          reason === DisconnectReason.ROOM_DELETED ||
          reason === DisconnectReason.ROOM_CLOSED ||
          reason === DisconnectReason.PARTICIPANT_REMOVED
        )
          onClosed();
        else setStopped(reason === DisconnectReason.DUPLICATE_IDENTITY ? "elsewhere" : "failed");
      }}
    >
      <Stage {...props} blocked={blocked} clearBlocked={() => setBlocked(false)} />
      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}

function Stage({
  peerName,
  onCheckIn,
  onLeave,
  children,
  blocked,
  clearBlocked,
}: CallStageProps & { blocked: boolean; clearBlocked: () => void }) {
  const t = useTranslations("videoCall");
  const room = useRoomContext();
  const connection = useConnectionState();
  const peer = useRemoteParticipants()[0];
  const { localParticipant, isCameraEnabled, isMicrophoneEnabled } = useLocalParticipant();
  const tracks = useTracks([Track.Source.Camera]).filter((track) => !track.publication.isMuted);
  const own = tracks.find((track) => track.participant.isLocal);
  const theirs = tracks.find((track) => !track.participant.isLocal);
  const connected = connection === ConnectionState.Connected;

  const checkIn = useEffectEvent(() => {
    if (!localParticipant.sid) return;
    void onCheckIn({
      connection: localParticipant.sid,
      camera: isCameraEnabled,
      microphone: isMicrophoneEnabled,
    });
  });
  // "Still connected": once on connecting (again), then every 30 seconds.
  useEffect(() => {
    if (!connected) return;
    checkIn();
    const timer = setInterval(() => checkIn(), CHECK_IN_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [connected]);

  const status =
    connection === ConnectionState.Reconnecting || connection === ConnectionState.SignalReconnecting
      ? t("reconnecting")
      : !connected
        ? t("connecting")
        : peer
          ? t("connected", { name: peerName })
          : t("waitingFor", { name: peerName });

  return (
    <section aria-label={t("title")} className="grid gap-3">
      <p role="status" className="text-sm font-semibold text-ink">
        {status}
      </p>
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-navy sm:aspect-video">
        {theirs ? (
          <VideoTrack trackRef={theirs} className="size-full object-contain" />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 p-4 text-center text-white">
            <User aria-hidden="true" className="size-12 opacity-80" />
            <p className="text-sm">
              {peer
                ? t("peerCameraOff", { name: peerName })
                : connected
                  ? t("waitingFor", { name: peerName })
                  : t("connecting")}
            </p>
          </div>
        )}
        <div className="absolute right-3 bottom-3 flex aspect-[3/4] w-24 items-center justify-center overflow-hidden rounded-lg border border-white/60 bg-ink text-center text-white sm:aspect-video sm:w-48">
          {own ? (
            <VideoTrack trackRef={own} className="size-full -scale-x-100 object-cover" />
          ) : (
            <span className="p-2 text-[13px]">{t("yourCameraOff")}</span>
          )}
          <span className="absolute bottom-1 left-1 rounded bg-ink/80 px-1.5 text-[13px]">
            {t("you")}
          </span>
        </div>
      </div>
      {blocked && <InlineAlert variant="warning">{t("mediaBlocked")}</InlineAlert>}
      <StartAudio
        label={t("playSound")}
        className="min-h-11 justify-self-start rounded-lg bg-amber px-4 font-semibold text-on-amber"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Toggle
          on={isMicrophoneEnabled}
          disabled={!connected}
          label={isMicrophoneEnabled ? t("micOn") : t("micOff")}
          icon={isMicrophoneEnabled ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
          onClick={async () => {
            clearBlocked();
            await localParticipant
              .setMicrophoneEnabled(!isMicrophoneEnabled)
              .catch(() => undefined);
          }}
        />
        <Toggle
          on={isCameraEnabled}
          disabled={!connected}
          label={isCameraEnabled ? t("cameraOn") : t("cameraOff")}
          icon={isCameraEnabled ? <Video aria-hidden="true" /> : <VideoOff aria-hidden="true" />}
          onClick={async () => {
            clearBlocked();
            await localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => undefined);
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => {
            void room.disconnect();
            onLeave();
          }}
        >
          <PhoneOff aria-hidden="true" className="size-4" />
          {t("leave")}
        </Button>
        {children}
      </div>
    </section>
  );
}

function Toggle({
  on,
  label,
  icon,
  disabled,
  onClick,
}: {
  on: boolean;
  label: string;
  icon: ReactNode;
  disabled: boolean;
  onClick: () => Promise<void>;
}) {
  return (
    <Button
      type="button"
      variant={on ? "outline" : "primary"}
      disabled={disabled}
      onClick={() => void onClick()}
      className="min-h-11 [&_svg]:size-4"
    >
      {icon}
      {label}
    </Button>
  );
}

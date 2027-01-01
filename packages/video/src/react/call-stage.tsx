"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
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
import { MessageSquare, Mic, MicOff, PhoneOff, User, Video, VideoOff } from "lucide-react";
import { useTranslations } from "next-intl";
import type { CheckInRequest } from "@acurexpress/api-contract";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { CHECK_IN_SECONDS } from "..";
import type { ConsultationChat } from "../hooks";
import { ChatPanel } from "./chat";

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
  /** The written chat; left out until the patient is admitted. */
  chat?: ConsultationChat;
  side: "patient" | "doctor";
  /** Extra controls: the doctor's Admit and End. */
  children?: ReactNode;
}

type Stopped = "failed" | "elsewhere" | null;

/** From this width (the call area, not the window) the chat stands beside the picture: Tailwind's @3xl. */
const WIDE_PX = 768;

/** One-to-one video call: the other person large, ourselves small, the chat beside or over it, one row of controls. */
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
  chat,
  side,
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

  const chatId = useId();
  const area = useRef<HTMLElement>(null);
  const chatButton = useRef<HTMLButtonElement>(null);
  const [pressedChat, setPressedChat] = useState(false);
  // Wide screens start with the chat open; after that it is the person's choice.
  const decideChat = useEffectEvent(() => {
    if (chat?.open === null) chat.setOpen((area.current?.offsetWidth ?? 0) >= WIDE_PX);
  });
  const hasChat = chat !== undefined;
  useEffect(() => {
    if (hasChat) decideChat();
  }, [hasChat]);
  // The call buttons take the place of the site's own bottom menu on phones (html[data-action-bar], read by both sites),
  // and the picture starts at the top, so picture and buttons fit one screen.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.actionBar = "on";
    area.current?.scrollIntoView?.({ block: "start" });
    return () => {
      delete root.dataset.actionBar;
    };
  }, []);
  const closeChat = () => {
    chat?.setOpen(false);
    chatButton.current?.focus();
  };

  const status =
    connection === ConnectionState.Reconnecting || connection === ConnectionState.SignalReconnecting
      ? t("reconnecting")
      : !connected
        ? t("connecting")
        : peer
          ? t("connected", { name: peerName })
          : t("waitingFor", { name: peerName });

  return (
    <section
      ref={area}
      aria-label={t("title")}
      className="@container grid scroll-mt-[calc(var(--header-h,4rem)+0.5rem)] gap-3"
    >
      <p role="status" className="text-sm font-semibold text-ink">
        {status}
      </p>
      <div
        className={cn(
          "relative grid gap-3",
          chat?.open && "@3xl:grid-cols-[minmax(0,1fr)_20rem] @5xl:grid-cols-[minmax(0,1fr)_22rem]",
        )}
      >
        <div
          className={cn(
            "relative aspect-[3/4] max-h-[60dvh] min-h-80 w-full overflow-hidden rounded-xl bg-navy @xl:aspect-video @xl:max-h-[75dvh] @3xl:min-h-[26rem]",
            chat?.open && "@max-3xl:invisible",
          )}
        >
          {theirs ? (
            <VideoTrack trackRef={theirs} className="absolute inset-0 size-full object-contain" />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white">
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
          <div className="absolute right-3 bottom-3 flex aspect-[3/4] w-24 items-center justify-center overflow-hidden rounded-lg border border-white/60 bg-ink text-center text-white @xl:aspect-video @xl:w-44">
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
        {chat?.open && (
          <div className="absolute inset-0 z-10 @3xl:relative @3xl:inset-auto">
            <ChatPanel
              id={chatId}
              chat={chat}
              side={side}
              peerName={peerName}
              focusOnOpen={pressedChat}
              onClose={closeChat}
            />
          </div>
        )}
      </div>
      {blocked && <InlineAlert variant="warning">{t("mediaBlocked")}</InlineAlert>}
      <StartAudio
        label={t("playSound")}
        className="min-h-11 justify-self-start rounded-lg bg-amber px-4 font-semibold text-on-amber"
      />
      <div className="panel sticky bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-stretch justify-center gap-1.5 border border-line p-1.5 @xl:static @xl:gap-3 @xl:p-3">
        <Control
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
        <Control
          on={isCameraEnabled}
          disabled={!connected}
          label={isCameraEnabled ? t("cameraOn") : t("cameraOff")}
          icon={isCameraEnabled ? <Video aria-hidden="true" /> : <VideoOff aria-hidden="true" />}
          onClick={async () => {
            clearBlocked();
            await localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => undefined);
          }}
        />
        {chat && (
          <Button
            ref={chatButton}
            type="button"
            variant="outline"
            aria-expanded={chat.open === true}
            aria-controls={chat.open ? chatId : undefined}
            onClick={() => {
              if (chat.open) return closeChat();
              setPressedChat(true);
              chat.setOpen(true);
            }}
            className={cn(CONTROL, "relative", chat.open && "bg-tint-blue")}
          >
            <MessageSquare aria-hidden="true" />
            {t("chat.title")}
            {chat.unread > 0 && (
              <span className="absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-blue px-1 text-[13px] leading-none text-white @xl:static">
                <span aria-hidden="true">{chat.unread > 9 ? "9+" : chat.unread}</span>
                <span className="sr-only">{t("chat.unread", { count: chat.unread })}</span>
              </span>
            )}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className={cn(CONTROL, "hover:bg-error-bg border-error text-error")}
          onClick={() => {
            void room.disconnect();
            onLeave();
          }}
        >
          <PhoneOff aria-hidden="true" />
          {t("leave")}
        </Button>
        {children && (
          <div className="flex basis-full justify-center @xl:basis-auto @xl:items-stretch">
            {children}
          </div>
        )}
      </div>
      <p role="status" className="sr-only">
        {chat && chat.unread > 0 ? t("chat.unread", { count: chat.unread }) : ""}
      </p>
    </section>
  );
}

/** Icon over label on phones, side by side from 576 px of call area; always at least 44 px high. */
const CONTROL =
  "min-h-14 min-w-0 max-w-28 flex-1 basis-0 flex-col justify-start gap-1 px-0.5 pt-2 text-[13px] whitespace-normal leading-tight [&_svg]:size-5 @xl:min-h-11 @xl:max-w-none @xl:flex-none @xl:basis-auto @xl:flex-row @xl:justify-center @xl:gap-2 @xl:px-4 @xl:pt-0 @xl:text-sm @xl:[&_svg]:size-4";

function Control({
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
      className={CONTROL}
    >
      {icon}
      {label}
    </Button>
  );
}

"use client";

import { useEffect, type ReactNode } from "react";
import { Camera, Check, Clock, FileText, Lightbulb, LogOut, Volume2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { useMediaCheck } from "./use-media-check";

const initials = (name: string) =>
  name
    .replace(/^dr\.?\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();

/**
 * The patient's waiting room (docs/specs/consult-chat-waiting-room.md §6): who they wait for, what happens next, and their
 * own picture. The picture starts by itself only when the camera was already checked, so no surprise question appears.
 */
export function WaitingRoom({
  peer,
  time,
  checked,
  onChecked,
  onLeave,
  children,
}: {
  peer: { name: string; speciality: string | null };
  /** The visit's time, already in words. */
  time: string;
  checked: boolean;
  onChecked?: (camera: boolean) => void;
  onLeave: () => void;
  /** A notice under the heading, for example that the connection is slow. */
  children?: ReactNode;
}) {
  const t = useTranslations("videoCall.waitingRoom");
  const { video, start, busy, stream, camera } = useMediaCheck(onChecked);
  useEffect(() => {
    if (!checked) return;
    const timer = setTimeout(() => void start(), 0);
    return () => clearTimeout(timer);
  }, [checked, start]);

  const steps = [
    { key: "here", done: true },
    { key: "admit", done: false },
    { key: "start", done: false },
  ] as const;
  const tips = [
    { key: "light", Icon: Lightbulb },
    { key: "sound", Icon: Volume2 },
    { key: "papers", Icon: FileText },
  ] as const;

  return (
    <section aria-labelledby="waiting-room" className="@container">
      <div className="grid gap-3 @3xl:grid-cols-[minmax(0,1fr)_22rem] @3xl:gap-4">
        <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-xl bg-navy text-white @xl:aspect-video @3xl:aspect-auto @3xl:min-h-[26rem]">
          {camera ? (
            <video
              ref={video}
              autoPlay
              playsInline
              muted
              aria-hidden="true"
              className="absolute inset-0 size-full -scale-x-100 object-cover"
            />
          ) : (
            <div className="grid justify-items-center gap-3 p-4 text-center">
              <p className="text-sm">{t(stream ? "soundOnly" : "cameraOff")}</p>
              {!stream && (
                <Button type="button" variant="onDark" disabled={busy} onClick={() => void start()}>
                  <Camera aria-hidden="true" />
                  {t("showMe")}
                </Button>
              )}
            </div>
          )}
          <span className="absolute bottom-2 left-2 rounded bg-ink/80 px-2 py-0.5 text-[13px]">
            {t("you")}
          </span>
        </div>

        <div className="panel flex flex-col gap-4 border border-line p-4 md:p-5">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="relative flex size-14 shrink-0 items-center justify-center rounded-full bg-tint-blue text-lg font-bold text-deep-blue"
            >
              <span className="absolute inset-0 rounded-full border-2 border-brand-blue motion-safe:animate-pulse" />
              {initials(peer.name)}
            </span>
            <div className="min-w-0">
              <p className="text-base font-bold break-words text-ink">{peer.name}</p>
              {peer.speciality && <p className="text-sm text-body">{peer.speciality}</p>}
              <p className="flex items-center gap-1.5 text-sm text-body">
                <Clock aria-hidden="true" className="size-4 shrink-0" />
                {time}
              </p>
            </div>
          </div>

          <div role="status" className="grid gap-1">
            <h2 id="waiting-room" className="text-base font-bold text-ink md:text-lg">
              {t("title")}
            </h2>
            <p className="text-sm text-body">{t("body", { name: peer.name })}</p>
          </div>
          {children}

          <ol className="grid gap-2">
            {steps.map((step, i) => (
              <li
                key={step.key}
                aria-current={i === 1 ? "step" : undefined}
                className={cn(
                  "flex items-center gap-3 text-sm",
                  i === 1 ? "font-semibold text-ink" : "text-body",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-bold",
                    step.done
                      ? "border-brand-blue bg-brand-blue text-white"
                      : i === 1
                        ? "border-brand-blue text-brand-blue"
                        : "border-line text-body",
                  )}
                >
                  {step.done ? <Check className="size-4" /> : i + 1}
                </span>
                {t(`steps.${step.key}`)}
              </li>
            ))}
          </ol>

          <ul className="grid gap-2 border-t border-line pt-3 text-[13px] text-body">
            {tips.map(({ key, Icon }) => (
              <li key={key} className="flex items-start gap-2">
                <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-blue" />
                {t(`tips.${key}`)}
              </li>
            ))}
          </ul>

          <Button
            type="button"
            variant="outline"
            onClick={onLeave}
            className="mt-auto w-full @xl:w-auto @xl:self-start"
          >
            <LogOut aria-hidden="true" />
            {t("leave")}
          </Button>
        </div>
      </div>
    </section>
  );
}

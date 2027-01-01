"use client";

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import { checkMedia, type MediaCheck } from "./media";

/** The camera and microphone check before a call. Nothing leaves the device; the picture stops when this goes away. */
export function MediaPreview({ onChecked }: { onChecked?: (camera: boolean) => void }) {
  const t = useTranslations("videoCall.preview");
  const [check, setCheck] = useState<MediaCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = check && typeof check === "object" ? check.stream : null;

  useEffect(() => {
    if (!stream) return;
    if (video.current) video.current.srcObject = stream;
    return () => stream.getTracks().forEach((track) => track.stop());
  }, [stream]);

  const start = async () => {
    setBusy(true);
    const result = await checkMedia();
    setCheck(result);
    setBusy(false);
    if (typeof result === "object") onChecked?.(result.camera);
  };
  const camera = check && typeof check === "object" && check.camera;

  return (
    <section aria-labelledby="media-preview" className="grid gap-3">
      <h2 id="media-preview" className="text-base font-bold text-ink">
        {t("title")}
      </h2>
      {camera && (
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          aria-hidden="true"
          className="aspect-video w-full max-w-md -scale-x-100 rounded-xl bg-navy object-cover"
        />
      )}
      <div role="status" className="text-sm text-body empty:hidden">
        {camera ? t("ready") : stream ? t("audioOnly") : null}
      </div>
      {(check === "blocked" || check === "none") && (
        <InlineAlert variant="error">{t(check)}</InlineAlert>
      )}
      {!stream && (
        <Button
          type="button"
          variant="outline"
          onClick={start}
          disabled={busy}
          className="min-h-11 justify-self-start"
        >
          <Camera aria-hidden="true" className="size-4" />
          {t("start")}
        </Button>
      )}
    </section>
  );
}

"use client";

import { Camera } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, InlineAlert } from "@acurexpress/ui";
import { useMediaCheck } from "./use-media-check";

/** The camera and microphone check before a call. Nothing leaves the device; the picture stops when this goes away. */
export function MediaPreview({ onChecked }: { onChecked?: (camera: boolean) => void }) {
  const t = useTranslations("videoCall.preview");
  const { video, start, busy, stream, camera, problem } = useMediaCheck(onChecked);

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
      {problem && <InlineAlert variant="error">{t(problem)}</InlineAlert>}
      {!stream && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void start()}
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

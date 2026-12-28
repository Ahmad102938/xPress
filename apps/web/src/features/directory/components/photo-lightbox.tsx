"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@acurexpress/ui";

export interface GalleryLabels {
  title: string;
  /** "Photo {n} of {name}", already filled per photo. */
  alts: string[];
  /** "Open photo {n} of {total}", already filled per photo. */
  opens: string[];
  /** "Photo {n} of {total}", already filled per photo. */
  counters: string[];
  previous: string;
  next: string;
  close: string;
}

/** The byte route of a clinic photo. Never an optimised copy: a photo HCQ hides must stop showing within a minute (C11). */
export const photoSrc = (reference: string, id: string) =>
  `/api/directory/photo/${reference}/${id}`;

const stepButton =
  "inline-flex min-h-11 items-center gap-1 rounded-md border border-line px-4 font-semibold text-ink hover:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none";

/**
 * C11 §6.5: one photo large, with Previous and Next (also the arrow keys). `photos` are the ones that still load,
 * `index` is a photo's place in the clinic's own order. The opener decides where focus returns.
 */
export function PhotoLightbox({
  reference,
  photos,
  index,
  labels,
  onIndex,
  onFail,
  onReturnFocus,
}: {
  reference: string;
  photos: { id: string; i: number }[];
  index: number | null;
  labels: GalleryLabels;
  onIndex: (index: number | null) => void;
  onFail: (id: string) => void;
  /** Focuses the tile that opened the dialog; false when it is gone. */
  onReturnFocus: () => boolean;
}) {
  const pos = index === null ? -1 : photos.findIndex((p) => p.i === index);
  const current = pos >= 0 ? photos[pos] : undefined;
  const step = (by: number) => {
    const next = photos[(pos + by + photos.length) % photos.length];
    if (pos >= 0 && next) onIndex(next.i);
  };
  return (
    <Dialog
      open={current !== undefined}
      onOpenChange={(open) => {
        if (!open) onIndex(null);
      }}
    >
      {current && (
        <DialogContent
          closeLabel={labels.close}
          className="max-w-3xl gap-3 p-4 sm:p-5"
          onCloseAutoFocus={(e) => {
            if (onReturnFocus()) e.preventDefault();
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") step(-1);
            if (e.key === "ArrowRight") step(1);
          }}
        >
          <DialogTitle className="pr-10">{labels.alts[current.i]}</DialogTitle>
          <DialogDescription aria-live="polite">{labels.counters[current.i]}</DialogDescription>
          {/* eslint-disable-next-line @next/next/no-img-element -- our own byte route */}
          <img
            src={photoSrc(reference, current.id)}
            alt={labels.alts[current.i] ?? ""}
            onError={() => {
              onFail(current.id);
              onIndex(null);
            }}
            className="max-h-[70dvh] w-full rounded-md bg-tint-blue-soft object-contain"
          />
          {photos.length > 1 && (
            <div className="flex justify-between gap-2">
              <button type="button" onClick={() => step(-1)} className={stepButton}>
                <ChevronLeft aria-hidden="true" className="size-4" />
                {labels.previous}
              </button>
              <button type="button" onClick={() => step(1)} className={stepButton}>
                {labels.next}
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

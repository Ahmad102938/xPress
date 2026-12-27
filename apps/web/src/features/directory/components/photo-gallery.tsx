"use client";

import { useRef, useState } from "react";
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

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.5): a clinic's photos, as a strip of lazy thumbnails; one opens
 * large in a dialog with Previous and Next (also the arrow keys), Escape closes and focus goes back to the tile.
 * Labels arrive translated from the server component. A tile whose image fails (hidden in the last minute) goes.
 */
export function PhotoGallery({
  reference,
  photoIds,
  labels,
}: {
  reference: string;
  photoIds: string[];
  labels: GalleryLabels;
}) {
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState<number | null>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  // The tile that opened the dialog gets focus back when it closes.
  const opener = useRef<number | null>(null);
  const visible = photoIds.map((id, i) => ({ id, i })).filter((p) => !failed.has(p.id));
  if (visible.length === 0) return null;
  const src = (id: string) => `/api/directory/photo/${reference}/${id}`;
  const fail = (id: string) =>
    setFailed((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  const pos = open === null ? -1 : visible.findIndex((p) => p.i === open);
  const current = pos >= 0 ? visible[pos] : undefined;
  const step = (by: number) => {
    if (pos < 0) return;
    const next = visible[(pos + by + visible.length) % visible.length];
    if (next) setOpen(next.i);
  };

  return (
    <section aria-labelledby="photos-title" className="rounded-lg border border-line bg-panel p-4">
      <h2 id="photos-title" className="text-lg font-bold">
        {labels.title}
      </h2>
      <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {visible.map(({ id, i }) => (
          <li key={id}>
            <button
              ref={(el) => {
                tiles.current[i] = el;
              }}
              type="button"
              aria-label={labels.opens[i]}
              onClick={() => {
                opener.current = i;
                setOpen(i);
              }}
              className="block w-full overflow-hidden rounded-md border border-line focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- our own byte route, already sized */}
              <img
                src={src(id)}
                alt={labels.alts[i] ?? ""}
                loading="lazy"
                decoding="async"
                onError={() => fail(id)}
                className="aspect-[4/3] w-full bg-tint-blue-soft object-cover"
              />
            </button>
          </li>
        ))}
      </ul>
      <Dialog
        open={current !== undefined}
        onOpenChange={(next) => {
          if (!next) setOpen(null);
        }}
      >
        {current && (
          <DialogContent
            closeLabel={labels.close}
            className="max-w-3xl gap-3 p-4 sm:p-5"
            onCloseAutoFocus={(e) => {
              const tile = tiles.current[opener.current ?? current.i];
              if (tile && !failed.has(photoIds[opener.current ?? current.i] ?? "")) {
                e.preventDefault();
                tile.focus();
              }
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
              src={src(current.id)}
              alt={labels.alts[current.i] ?? ""}
              onError={() => {
                fail(current.id);
                setOpen(null);
              }}
              className="max-h-[70dvh] w-full rounded-md bg-tint-blue-soft object-contain"
            />
            {visible.length > 1 && (
              <div className="flex justify-between gap-2">
                <button
                  type="button"
                  onClick={() => step(-1)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line px-4 font-semibold text-ink hover:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                >
                  <ChevronLeft aria-hidden="true" className="size-4" />
                  {labels.previous}
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line px-4 font-semibold text-ink hover:border-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                >
                  {labels.next}
                  <ChevronRight aria-hidden="true" className="size-4" />
                </button>
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

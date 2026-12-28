"use client";

import { useRef, useState } from "react";
import { cn } from "@acurexpress/ui";
import { HERO_PHOTOS } from "./gallery-size";
import { PhotoLightbox, photoSrc, type GalleryLabels } from "./photo-lightbox";

export type { GalleryLabels };

/** The desktop mosaic by number of photos (UI-P1 §6): [the grid, the first photo]. The others take one cell each. */
const MOSAIC: Record<number, [string, string]> = {
  1: ["md:grid-cols-1", ""],
  2: ["md:grid-cols-2", ""],
  3: ["md:grid-cols-3 md:grid-rows-2", "md:col-span-2 md:row-span-2"],
  4: ["md:grid-cols-4 md:grid-rows-3", "md:col-span-3 md:row-span-3"],
  5: ["md:grid-cols-4 md:grid-rows-2", "md:col-span-2 md:row-span-2"],
};

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.5), restyled by UI-P1: a clinic's photos. "hero" is a swipeable
 * row with a counter on phones and a mosaic from md; "grid" is every photo as a tile. One opens large in the
 * lightbox. Labels arrive translated from the server component. A photo that fails (hidden in the last minute) goes.
 */
export function PhotoGallery({
  reference,
  photoIds,
  labels,
  variant = "grid",
  viewAll,
  className,
}: {
  reference: string;
  photoIds: string[];
  labels: GalleryLabels;
  variant?: "hero" | "grid";
  /** Hero only: "View all {n} photos", already filled. */
  viewAll?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState<number | null>(null);
  const [at, setAt] = useState(0);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const all = useRef<HTMLButtonElement>(null);
  // What opened the dialog gets focus back when it closes: a photo's tile, or the "View all" button.
  const opener = useRef<number | "all">("all");
  const visible = photoIds.map((id, i) => ({ id, i })).filter((p) => !failed.has(p.id));
  if (visible.length === 0) return null;
  const fail = (id: string) => setFailed((prev) => new Set(prev).add(id));
  const hero = variant === "hero";
  const [grid, first] = MOSAIC[Math.min(visible.length, HERO_PHOTOS)]!;

  const tile = ({ id, i }: { id: string; i: number }, k: number) => (
    <li
      key={id}
      className={
        hero
          ? cn("w-full shrink-0 md:w-auto", k === 0 && first, k >= HERO_PHOTOS && "md:hidden")
          : undefined
      }
    >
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
        className={cn(
          "block w-full cursor-pointer overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand-blue",
          hero ? "h-full" : "rounded-lg border border-line",
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- our own byte route, already sized */}
        <img
          // A photo can fail before React is listening (the page comes from the server): look once it is.
          ref={(el) => {
            if (el?.complete && el.naturalWidth === 0) fail(id);
          }}
          src={photoSrc(reference, id)}
          alt={labels.alts[i] ?? ""}
          loading={hero && k === 0 ? "eager" : "lazy"}
          fetchPriority={hero && k === 0 ? "high" : undefined}
          decoding="async"
          onError={() => fail(id)}
          className={cn(
            "w-full bg-tint-blue-soft object-cover hover:opacity-95 motion-safe:transition-opacity",
            hero ? "aspect-[2/1] md:aspect-auto md:h-full" : "aspect-[4/3]",
          )}
        />
      </button>
    </li>
  );
  const lightbox = (
    <PhotoLightbox
      reference={reference}
      photos={visible}
      index={open}
      labels={labels}
      onIndex={setOpen}
      onFail={fail}
      onReturnFocus={() => {
        const el = opener.current === "all" ? all.current : tiles.current[opener.current];
        el?.focus();
        return !!el;
      }}
    />
  );

  if (!hero)
    return (
      <section
        id="photos"
        aria-labelledby="photos-title"
        className={cn(
          "rounded-card border border-line bg-panel p-3.5 shadow-card md:p-5",
          className,
        )}
      >
        <h2
          id="photos-title"
          className="text-[17px] leading-6 font-bold text-ink md:text-xl md:leading-7"
        >
          {labels.title}
        </h2>
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">{visible.map(tile)}</ul>
        {lightbox}
      </section>
    );
  return (
    <section
      aria-label={labels.title}
      className={cn("relative overflow-hidden rounded-card", className)}
    >
      <ul
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        className={cn("scroller scroll-p-0 md:grid md:h-90 md:gap-2 md:overflow-hidden", grid)}
      >
        {visible.map(tile)}
      </ul>
      {visible.length > 1 && (
        <span
          aria-hidden="true"
          className="absolute right-3 bottom-3 rounded-full bg-ink/75 px-2.5 py-1 text-[13px] leading-[18px] font-semibold text-white tabular-nums md:hidden"
        >
          {Math.min(at + 1, visible.length)} / {visible.length}
        </span>
      )}
      {viewAll && visible.length >= HERO_PHOTOS && (
        <button
          ref={all}
          type="button"
          onClick={() => {
            opener.current = "all";
            setOpen(visible[0]!.i);
          }}
          className="absolute right-4 bottom-4 hidden min-h-11 cursor-pointer items-center rounded-md border border-line bg-panel px-4 text-sm font-semibold text-ink shadow-card hover:text-brand-blue md:inline-flex"
        >
          {viewAll}
        </button>
      )}
      {lightbox}
    </section>
  );
}

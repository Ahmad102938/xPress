"use client";

import { useState } from "react";

/**
 * The small square beside a business name in staff lists: the business's approved logo when `logoSrc` is
 * given and loads, else its first letter. The letter shows until the image has loaded (no flash of a
 * broken image) and stays if the route answers 404. Lazy, so only rows on screen ask. Decorative: the
 * name follows it.
 */
export function NameTile({ name, logoSrc }: { name: string | null; logoSrc?: string | null }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const letter = (name ?? "").trim().charAt(0).toUpperCase() || "?";
  const tryImage = Boolean(logoSrc) && state !== "failed";
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-tint-blue text-base font-bold text-deep-blue ring-1 ring-line"
    >
      {state !== "loaded" && letter}
      {tryImage && (
        // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
        <img
          src={logoSrc!}
          alt=""
          width={40}
          height={40}
          loading="lazy"
          className={
            state === "loaded" ? "size-full bg-white object-contain" : "absolute size-0 opacity-0"
          }
          onLoad={() => setState("loaded")}
          onError={() => setState("failed")}
        />
      )}
    </span>
  );
}

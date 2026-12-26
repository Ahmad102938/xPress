"use client";

import { useState } from "react";
import { Pill } from "lucide-react";

/**
 * S-UI1c (docs/specs/shop-logo-everywhere.md §3.4): the shop page header tile. The current, HCQ-approved logo
 * from the admin logo route (versioned by file id), else the shop icon. Decorative: the name follows.
 */
export function ShopLogo({
  shopId,
  logo,
}: {
  shopId: string;
  logo: { file_id: string; state: string } | null;
}) {
  const [failed, setFailed] = useState(false);
  const show = logo !== null && logo.state === "uploaded" && !failed;
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-brand-blue text-white shadow-sm"
    >
      {show ? (
        // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
        <img
          src={`/api/shops/${shopId}/logo?v=${logo.file_id.slice(0, 8)}`}
          alt=""
          width={48}
          height={48}
          className="size-full bg-white object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <Pill className="size-6" />
      )}
    </span>
  );
}

/**
 * The shops list tile (S-UI1c follow-up): the list rows carry no logo data, so the tile asks the same staff
 * logo route and shows the shop icon until the image has loaded; a shop without an approved logo gets a 404
 * and keeps the icon. Lazy, so only rows on screen ask. Decorative: the name follows.
 */
export function ShopListLogo({ shopId, size = "md" }: { shopId: string; size?: "md" | "lg" }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const lg = size === "lg";
  return (
    <span
      aria-hidden="true"
      className={
        lg
          ? "relative inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-brand-blue text-white shadow-sm"
          : "relative inline-flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-blue text-white"
      }
    >
      {state !== "loaded" && <Pill className={lg ? "size-6" : "size-5"} />}
      {state !== "failed" && (
        // eslint-disable-next-line @next/next/no-img-element -- our own small image route, already sized
        <img
          src={`/api/shops/${shopId}/logo?v=list`}
          alt=""
          width={lg ? 48 : 40}
          height={lg ? 48 : 40}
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

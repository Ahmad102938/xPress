import { Check, MapPin, Navigation, UserRound, Video } from "lucide-react";
import { cn } from "@acurexpress/ui";
import { TYPE_THEME, type LandingType } from "./type-theme";

/**
 * Decorative drawings for the landing page. All are hidden from screen readers and hold no words,
 * names or numbers, so nothing in them can be read as a claim or as real data.
 */

/** The hero's street map with a dashed route, as a background texture. */
export function MapLines({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 180"
      preserveAspectRatio="xMidYMid slice"
      className={cn("pointer-events-none absolute inset-0 size-full", className)}
    >
      <path
        d="M0 52 H320 M0 128 H320 M86 0 V180 M226 0 V180"
        stroke="white"
        strokeWidth="9"
        opacity="0.09"
      />
      <path
        d="M-4 138 C 50 176, 96 116, 150 142 S 236 168, 324 96"
        stroke="white"
        strokeWidth="2"
        strokeDasharray="4 6"
        fill="none"
        opacity="0.4"
      />
    </svg>
  );
}

const bar = "block h-1.5 rounded-full bg-line";

/** A small tilted card that peeks out of the corner of a "Who can join" header. */
export function TypeArt({ type }: { type: LandingType }) {
  const { icon: Icon, tile, gradient } = TYPE_THEME[type];
  return (
    <span
      aria-hidden="true"
      className="absolute -right-3 -bottom-5 block w-32 -rotate-6 rounded-2xl bg-panel p-3 shadow-xl"
    >
      <span className="flex items-center gap-2">
        <span className={cn("inline-flex size-8 items-center justify-center rounded-lg", tile)}>
          <Icon className="size-4.5" />
        </span>
        <span className="flex-1 space-y-1.5">
          <span className={cn(bar, "w-full bg-line-strong/60")} />
          <span className={cn(bar, "w-2/3")} />
        </span>
      </span>
      {type === "shop" && (
        <span className="mt-3 flex h-14 items-center justify-between rounded-lg bg-tint-green px-3">
          <MapPin className="size-6 text-brand-green" />
          <span className="mx-1 flex-1 border-t-2 border-dashed border-brand-green/50" />
          <span className="inline-flex size-7 items-center justify-center rounded-full bg-brand-green text-white">
            <Navigation className="size-3.5" />
          </span>
        </span>
      )}
      {type === "clinic" && (
        <span className="mt-3 block h-14 space-y-1.5">
          {[0, 1].map((row) => (
            <span key={row} className="flex items-center gap-2 rounded-lg bg-tint-blue px-2 py-1">
              <UserRound className="size-4 text-brand-blue" />
              <span className={cn(bar, "flex-1 bg-brand-line")} />
              <Check className="size-3.5 text-brand-blue" strokeWidth={3} />
            </span>
          ))}
        </span>
      )}
      {type === "doctor" && (
        <span className="mt-3 grid h-14 grid-cols-2 gap-1.5">
          {[Video, MapPin].map((Mode, i) => (
            <span
              key={i}
              className={cn(
                "inline-flex h-11 items-center justify-center rounded-lg",
                i === 0 ? cn("bg-gradient-to-br text-white", gradient) : tile,
              )}
            >
              <Mode className="size-5" />
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

/** Mini previews for "What you get". */
export function GetArt({ item }: { item: "appointments" | "orders" | "dashboard" | "statements" }) {
  return (
    <span
      aria-hidden="true"
      className="relative flex h-36 items-end justify-center overflow-hidden rounded-xl bg-gradient-to-br from-tint-blue to-tint-blue-strong px-4 pt-3.5 md:px-5 md:pt-5"
    >
      <span className="block h-full w-full max-w-60 rounded-t-xl bg-panel p-3 shadow-lg">
        {item === "appointments" && (
          <span className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: 15 }, (_, i) => (
              <span
                key={i}
                className={cn(
                  "inline-flex h-7 items-center justify-center rounded-md bg-tint-blue",
                  i === 7 && "bg-brand-blue text-white",
                  (i === 3 || i === 11) && "bg-tint-green text-green-ink",
                )}
              >
                {(i === 7 || i === 3 || i === 11) && <Check className="size-3.5" strokeWidth={3} />}
              </span>
            ))}
          </span>
        )}
        {item === "dashboard" && (
          <span className="flex h-full gap-3">
            <span className="block w-9 space-y-2 rounded-lg bg-sidebar p-2">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className={cn("block h-1.5 rounded-full", i === 0 ? "bg-white" : "bg-white/35")}
                />
              ))}
            </span>
            <span className="grid flex-1 grid-cols-2 content-start gap-2">
              <span className="col-span-2 block h-8 rounded-lg bg-brand-blue" />
              <span className="block h-12 rounded-lg bg-tint-green" />
              <span className="block h-12 rounded-lg bg-tint-teal" />
            </span>
          </span>
        )}
        {(item === "statements" || item === "orders") && (
          <span className="block space-y-3">
            <span className={cn(bar, "w-1/3 bg-line-strong/60")} />
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="flex items-center justify-between border-b border-dashed border-line pb-2.5"
              >
                <span className={cn(bar, i === 1 ? "w-1/2" : "w-2/5")} />
                <span className={cn(bar, "w-8 bg-brand-green/60")} />
              </span>
            ))}
          </span>
        )}
      </span>
    </span>
  );
}

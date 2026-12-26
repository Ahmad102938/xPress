import { useId } from "react";
import { cn } from "../lib/utils";

/**
 * The A-CureXpress symbol (the A with the plus and speed lines), redrawn as a vector from HCQ's logo
 * artwork (2026-11-25): transparent, sharp at any size, about 1 KB. Decorative: pair it with the name
 * as real text (see `Logo`). Size it by height (`h-7`); the width follows the 720:488 artwork.
 * Brand colours: sky blue #04B4FC, green #00B440, dark green #007C3C.
 */
export function LogoMark({ className }: { className?: string }) {
  // Each copy gets its own mask ids: a mask inside a hidden copy (e.g. the desktop header on a phone) would blank the others.
  const id = useId();
  const a = `${id}a`;
  const g = `${id}g`;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="440 -4 720 488"
      className={cn("h-7 w-auto shrink-0", className)}
    >
      <defs>
        <mask id={a} maskUnits="userSpaceOnUse" x="440" y="-4" width="720" height="488">
          <rect x="440" y="-4" width="720" height="488" fill="#fff" />
          <g fill="#000">
            <rect x="936" y="136" width="134" height="325" rx="29" />
            <rect x="837" y="232" width="336" height="133" rx="29" />
          </g>
        </mask>
        <mask id={g} maskUnits="userSpaceOnUse" x="440" y="-4" width="720" height="488">
          <rect x="440" y="-4" width="720" height="488" fill="#fff" />
          <g fill="#000">
            <path d="M936 345V165a29 29 0 0 1 29 -29H1070V345Z" />
            <path d="M837 345V261a29 29 0 0 1 29 -29H1173V345Z" />
          </g>
        </mask>
      </defs>
      <path
        fill="#04B4FC"
        d="M637 50H755L735 96H637A23 23 0 0 1 637 50ZM633.5 119H725L705 164H633.5A22.5 22.5 0 0 1 633.5 119ZM479.5 188H694L675 233H479.5A22.5 22.5 0 0 1 479.5 188ZM469.5 312H639L619 359H469.5A23.5 23.5 0 0 1 469.5 312ZM546 382H610L591 426H546A22 22 0 0 1 546 382Z"
      />
      <g fill="#04B4FC">
        <circle cx="568" cy="140.5" r="23.5" />
        <circle cx="557.5" cy="272" r="23.5" />
        <circle cx="480" cy="402" r="23.5" />
      </g>
      <path fill="#00B440" mask={`url(#${g})`} d="M822 0L927 0L1120 480L1001 480Z" />
      <path
        fill="#04B4FC"
        mask={`url(#${a})`}
        d="M812 0L919 0L718 480L603 480ZM690 277H905V367H690Z"
      />
      <g fill="#007C3C">
        <rect x="956" y="156" width="94" height="285" rx="9" />
        <rect x="857" y="252" width="296" height="93" rx="9" />
      </g>
    </svg>
  );
}

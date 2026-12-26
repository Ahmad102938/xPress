import { cn } from "../lib/utils";
import { LogoMark } from "./logo-mark";

/**
 * A-CureXpress logo: the symbol (`LogoMark`, from HCQ's artwork) and the name.
 * Decorative mark + text, so the brand name is real text for screen readers and translation.
 */
export function Logo({
  className,
  textClassName,
  markClassName,
  tone = "default",
}: {
  className?: string;
  /** e.g. "sr-only md:not-sr-only" to show only the mark on small screens (name stays readable). */
  textClassName?: string;
  /** Size the symbol by height, e.g. "h-6" where space is tight (default h-7). */
  markClassName?: string;
  tone?: "default" | "light";
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      {tone === "light" ? (
        // On dark backgrounds the symbol sits on a white tile: its sky blue does not read on deep blue.
        <span className="inline-flex shrink-0 rounded-lg bg-white px-1 py-0.5">
          <LogoMark className={cn("h-6", markClassName)} />
        </span>
      ) : (
        <LogoMark className={markClassName} />
      )}
      <span
        className={cn(
          "text-lg leading-none font-extrabold tracking-tight whitespace-nowrap",
          tone === "light" ? "text-white" : "text-ink",
          textClassName,
        )}
      >
        A-Cure<span className={tone === "light" ? "text-white" : "text-brand-green"}>X</span>press
      </span>
    </span>
  );
}

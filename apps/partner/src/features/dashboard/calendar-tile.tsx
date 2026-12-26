import { cn } from "@acurexpress/ui";

/**
 * A desk-calendar page: an amber band on top (month or weekday) over an off-white sheet with the date.
 * Decorative unless the caller gives the surrounding link or heading a full date for screen readers.
 */
export function CalendarTile({
  band,
  date,
  foot,
  size = "lg",
  current = false,
  className,
}: {
  band: string;
  date: string;
  foot?: React.ReactNode;
  size?: "lg" | "sm";
  /** Today: a ring around the page, so it stands out by shape (the week strip also links its full date). */
  current?: boolean;
  className?: string;
}) {
  const lg = size === "lg";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 flex-col overflow-hidden bg-stone-50 text-center shadow-sm",
        lg ? "w-16 rounded-xl ring-1 ring-black/10" : "w-full rounded-lg ring-1 ring-line",
        current && !lg && "ring-2 ring-deep-blue",
        className,
      )}
    >
      <span
        className={cn(
          // Amber band like a desk-calendar app icon; dark text on amber (white would fail contrast).
          "block bg-amber font-bold tracking-wider text-on-amber uppercase",
          lg ? "py-0.5 text-[11px]" : "py-0.5 text-[10px]",
        )}
      >
        {band}
      </span>
      {/* Two thin rings, like the binding of a desk calendar. */}
      <span aria-hidden="true" className="relative block h-0">
        <span className="absolute -top-[3px] left-[28%] h-1.5 w-1 rounded-full bg-on-amber/45" />
        <span className="absolute -top-[3px] right-[28%] h-1.5 w-1 rounded-full bg-on-amber/45" />
      </span>
      <span
        className={cn(
          "block leading-none font-extrabold text-ink tabular-nums",
          lg ? "pt-1.5 text-2xl" : "pt-1.5 text-base",
        )}
      >
        {date}
      </span>
      {foot !== undefined && (
        <span
          className={cn("block pb-1.5 text-body", lg ? "pt-0.5 text-[11px]" : "pt-1 text-[11px]")}
        >
          {foot}
        </span>
      )}
    </span>
  );
}

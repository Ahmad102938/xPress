import { cn } from "@acurexpress/ui";

/** A visit's status as a coloured pill; the words always carry the meaning (colour is extra). */
const TONE: Record<string, string> = {
  confirmed: "bg-tint-blue text-deep-blue",
  checked_in: "bg-tint-blue-soft text-deep-blue ring-1 ring-brand-blue/30",
  completed: "bg-tint-green text-green-ink",
  no_show: "bg-warning-bg text-ink ring-1 ring-warning/40",
  cancelled: "bg-page text-body ring-1 ring-line",
};

export function StatusPill({ status, label }: { status: string; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONE[status] ?? "bg-page text-ink",
      )}
    >
      {label}
    </span>
  );
}

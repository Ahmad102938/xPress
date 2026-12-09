import { ArrowDownRight, ArrowRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import { cn } from "@acurexpress/ui";
import { Sparkline } from "./charts";

/** KPI tile: label, value, optional delta chip, caption, progress bar and sparkline. */
export function KpiCard({
  label,
  value,
  icon: Icon,
  delta,
  caption,
  progress,
  series,
  seriesLabel,
}: {
  label: string;
  value: string;
  icon?: LucideIcon;
  delta?: { label: string; tone: "up" | "down" | "flat" };
  caption?: string;
  progress?: number;
  series?: number[];
  seriesLabel?: string;
}) {
  const DeltaIcon =
    delta?.tone === "up" ? ArrowUpRight : delta?.tone === "down" ? ArrowDownRight : ArrowRight;
  return (
    <div className="panel flex h-full min-w-0 flex-col bg-panel p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-body">{label}</p>
        {Icon && (
          <span
            aria-hidden="true"
            className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-tint-blue text-brand-blue sm:inline-flex"
          >
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-2">
        <p className="text-xl font-bold tracking-tight break-words text-ink tabular-nums sm:text-2xl">
          {value}
        </p>
        {delta && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold",
              delta.tone === "up"
                ? "bg-tint-green text-green-ink"
                : delta.tone === "down"
                  ? "bg-warning-bg text-warning"
                  : "bg-page text-body",
            )}
          >
            <DeltaIcon aria-hidden="true" className="size-3.5" />
            {delta.label}
          </span>
        )}
      </div>
      {caption && <p className="mt-0.5 text-xs text-body">{caption}</p>}
      {progress !== undefined && (
        <div className="mt-auto pt-3">
          <div
            role="progressbar"
            aria-label={label}
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 overflow-hidden rounded-full bg-tint-blue"
          >
            <div
              className="h-full rounded-full bg-brand-blue"
              style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
            />
          </div>
        </div>
      )}
      {series && series.length > 1 && (
        <div className="mt-auto pt-3">
          <Sparkline values={series} label={seriesLabel ?? label} />
        </div>
      )}
    </div>
  );
}

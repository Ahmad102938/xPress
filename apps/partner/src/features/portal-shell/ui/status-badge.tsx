import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock3,
  EyeOff,
  Hourglass,
  Info,
  PauseCircle,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@acurexpress/ui";

/**
 * Status chip: always an icon AND text, never colour alone (D10). Green only for approved, live or
 * completed; amber for needs setup, attention or pending; red for errors, rejected, suspended or
 * destructive; blue for neutral information.
 */
export type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const TONE: Record<Tone, string> = {
  success: "bg-tint-green text-green-ink",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger-ink",
  info: "bg-tint-blue text-deep-blue",
  neutral: "bg-panel text-body ring-1 ring-line",
};

export const TONE_ICON: Record<Tone, LucideIcon> = {
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleX,
  info: Info,
  neutral: CircleDashed,
};

export const STATUS_ICONS = { Ban, Clock3, EyeOff, Hourglass, PauseCircle } as const;

export function StatusBadge({
  tone,
  label,
  icon,
  className,
  size = "sm",
}: {
  tone: Tone;
  label: string;
  icon?: LucideIcon;
  className?: string;
  size?: "sm" | "md";
}) {
  const Icon = icon ?? TONE_ICON[tone];
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 rounded-full font-semibold whitespace-nowrap",
        size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-sm",
        TONE[tone],
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        className={size === "sm" ? "size-3.5" : "size-4"}
        strokeWidth={2.25}
      />
      {label}
    </span>
  );
}

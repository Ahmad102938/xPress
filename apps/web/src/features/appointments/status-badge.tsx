import {
  ArrowRightLeft,
  CalendarCheck,
  Check,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  Clock,
  MapPin,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@acurexpress/ui";
import type { PatientAppointment } from "./data";

/** Which badge a visit shows: its status, a move, or a visit time that passed with nothing recorded. */
export type BadgeKind = PatientAppointment["status"] | "moved" | "passed";

const STYLE: Record<BadgeKind, { Icon: LucideIcon; tone: string }> = {
  confirmed: { Icon: CalendarCheck, tone: "bg-tint-blue text-brand-blue" },
  checked_in: { Icon: MapPin, tone: "bg-teal-50 text-teal-800" },
  completed: { Icon: CheckCircle2, tone: "bg-tint-green text-green-ink" },
  no_show: { Icon: CircleAlert, tone: "bg-warning-bg text-amber-800" },
  cancelled: { Icon: XCircle, tone: "bg-panel text-error ring-1 ring-error/40" },
  moved: { Icon: CalendarClock, tone: "bg-tint-blue text-brand-blue" },
  passed: { Icon: Clock, tone: "bg-warning-bg text-amber-800" },
};

/** PA1: the visit's status as icon + text (never colour alone); shared by the list and the detail page. */
export function StatusBadge({
  kind,
  text,
  className,
}: {
  kind: BadgeKind;
  text: string;
  className?: string;
}) {
  const { Icon, tone } = STYLE[kind];
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold",
        tone,
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
      {text}
    </span>
  );
}

const SEAL: Record<BadgeKind, { Icon: LucideIcon; tone: string }> = {
  confirmed: { Icon: CalendarCheck, tone: "bg-brand-blue" },
  checked_in: { Icon: MapPin, tone: "bg-teal-700" },
  completed: { Icon: Check, tone: "bg-green-700" },
  no_show: { Icon: CircleAlert, tone: "bg-amber-700" },
  cancelled: { Icon: X, tone: "bg-red-700" },
  moved: { Icon: ArrowRightLeft, tone: "bg-indigo-700" },
  passed: { Icon: Clock, tone: "bg-slate-600" },
};

/**
 * The status as a round seal on a record's corner: a white icon (a different shape for every status, so colour is
 * never the only signal) on a coloured circle, with the words as a tooltip and for screen readers. The parent needs
 * `relative`. The detail page still shows the words in full.
 */
export function StatusSeal({
  kind,
  text,
  className,
}: {
  kind: BadgeKind;
  text: string;
  className?: string;
}) {
  const { Icon, tone } = SEAL[kind];
  return (
    <span
      title={text}
      className={cn(
        "absolute -top-2.5 -right-2.5 flex size-7 items-center justify-center rounded-full text-white shadow-sm ring-4 ring-page",
        tone,
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-4" strokeWidth={2.75} />
      <span className="sr-only">{text}</span>
    </span>
  );
}

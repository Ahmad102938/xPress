import {
  Ban,
  CalendarClock,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock3,
  CreditCard,
  EyeOff,
  Hourglass,
  Inbox,
  PauseCircle,
  PenLine,
  Radio,
  ThumbsUp,
  TriangleAlert,
  UserCheck,
  UserX,
  Video,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { StatusBadge, type Tone } from "./status-badge";

/**
 * Every status shown in the portal, mapped once to a tone, an icon and a label key under
 * portal.status.<kind>.<value>. Pages never pick colours themselves.
 */
const MAP = {
  listing: {
    not_visible: ["warning", EyeOff],
    live: ["success", Radio],
    paused: ["danger", PauseCircle],
  },
  request: {
    new: ["info", Inbox],
    accepted: ["info", ThumbsUp],
    in_progress: ["warning", Clock3],
    completed: ["success", CircleCheck],
    declined: ["danger", CircleX],
  },
  booking: {
    requested: ["info", Inbox],
    pending_payment: ["warning", CreditCard],
    confirmed: ["info", CircleCheck],
    checked_in: ["info", UserCheck],
    completed: ["success", CircleCheck],
    reschedule_requested: ["warning", CalendarClock],
    cancelled: ["neutral", Ban],
    rejected: ["danger", CircleX],
    no_show: ["neutral", UserX],
  },
  document: {
    verified: ["success", CircleCheck],
    pending_review: ["warning", Hourglass],
    needs_update: ["warning", PenLine],
    expired: ["danger", TriangleAlert],
    // P1: a licence that expires within the reminder window (docs/specs/shop-partner-p1.md §7.3).
    due_soon: ["warning", CalendarClock],
  },
  consult: {
    booked: ["info", Clock3],
    ready: ["success", Video],
    in_consultation: ["info", Video],
    completed: ["success", CircleCheck],
  },
  link: {
    active: ["success", CircleCheck],
    pending: ["warning", Hourglass],
    ended: ["neutral", CircleDashed],
  },
  checklist: {
    done: ["success", CircleCheck],
    needs_setup: ["warning", TriangleAlert],
  },
  statement: {
    pending: ["warning", Hourglass],
    approved: ["info", ThumbsUp],
    paid: ["success", CircleCheck],
  },
  clinicStatus: {
    draft: ["neutral", CircleDashed],
    pending_verification: ["warning", Hourglass],
    active: ["success", CircleCheck],
    paused: ["danger", PauseCircle],
  },
  doctorStatus: {
    pending_approval: ["warning", Hourglass],
    registered: ["neutral", CircleDashed],
    verified: ["success", CircleCheck],
    suspended_expired: ["danger", CircleX],
  },
} as const satisfies Record<string, Record<string, readonly [Tone, LucideIcon]>>;

export type StatusKind = keyof typeof MAP;
export type StatusValue<K extends StatusKind> = keyof (typeof MAP)[K] & string;

export function statusTone<K extends StatusKind>(kind: K, value: StatusValue<K>): Tone {
  return (MAP[kind] as Record<string, readonly [Tone, LucideIcon]>)[value]![0];
}

export function Status<K extends StatusKind>({
  kind,
  value,
  size,
  className,
}: {
  kind: K;
  value: StatusValue<K>;
  size?: "sm" | "md";
  className?: string;
}) {
  const t = useTranslations("portal.status");
  const [tone, icon] = (MAP[kind] as Record<string, readonly [Tone, LucideIcon]>)[value]!;
  // Keys are checked by the messages parity test and status.test.tsx.
  const label = t(`${kind}.${value}` as never);
  return <StatusBadge tone={tone} icon={icon} label={label} size={size} className={className} />;
}

export const STATUS_MAP = MAP;

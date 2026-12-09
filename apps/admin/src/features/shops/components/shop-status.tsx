import {
  Ban,
  CalendarClock,
  CircleCheck,
  Eye,
  FilePen,
  FileWarning,
  PauseCircle,
  PenLine,
  ShieldAlert,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { ChangeStatus, EffectiveState, LicenceStatus } from "../schema";

const pill =
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap";

const STATE: Record<EffectiveState, [LucideIcon, string]> = {
  draft: [FilePen, "bg-page text-body"],
  in_review: [Eye, "bg-tint-blue text-deep-blue"],
  changes_requested: [PenLine, "bg-tint-cream text-warning"],
  approved: [CircleCheck, "bg-tint-green text-green-ink"],
  paused: [PauseCircle, "bg-page text-body"],
  suspended: [Ban, "bg-warning-bg text-ink"],
};

/** Effective state of a shop record as icon plus text (never colour alone). */
export function ShopStateLabel({
  state,
  className,
}: {
  state: EffectiveState;
  className?: string;
}) {
  const t = useTranslations("shops.state");
  const [Icon, tone] = STATE[state];
  return (
    <span className={cn(pill, tone, className)}>
      <Icon aria-hidden="true" className="size-3.5" />
      {t(state)}
    </span>
  );
}

/** Licence badge, shown only when a licence is due soon or expired. */
export function LicenceLabel({ status, className }: { status: LicenceStatus; className?: string }) {
  const t = useTranslations("shops.licenceStatus");
  if (status === "valid") return null;
  const Icon = status === "expired" ? TriangleAlert : CalendarClock;
  return (
    <span
      className={cn(
        pill,
        status === "expired" ? "bg-warning-bg text-ink" : "bg-tint-cream text-warning",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {t(status)}
    </span>
  );
}

const CHANGE: Record<ChangeStatus, [LucideIcon, string]> = {
  pending: [Eye, "bg-tint-blue text-deep-blue"],
  approved: [CircleCheck, "bg-tint-green text-green-ink"],
  rejected: [Ban, "bg-warning-bg text-ink"],
  withdrawn: [FilePen, "bg-page text-body"],
};

export function ChangeStatusLabel({ status }: { status: ChangeStatus }) {
  const t = useTranslations("shops.changeStatus");
  const [Icon, tone] = CHANGE[status];
  return (
    <span className={cn(pill, tone)}>
      <Icon aria-hidden="true" className="size-3.5" />
      {t(status)}
    </span>
  );
}

/** P2: an item with a senior reviewer (icon and text). */
/** P3: a licence staff asked the partner to renew (icon + text, never colour alone). */
export function NeedsUpdateLabel({ className }: { className?: string }) {
  const t = useTranslations("shops.licence");
  return (
    <span className={cn(pill, "bg-panel text-error ring-1 ring-error", className)}>
      <FileWarning aria-hidden="true" className="size-3.5" />
      {t("needsUpdate")}
    </span>
  );
}

export function EscalatedLabel({ className }: { className?: string }) {
  const t = useTranslations("shops.detail");
  return (
    <span className={cn(pill, "bg-tint-cream text-warning", className)}>
      <ShieldAlert aria-hidden="true" className="size-3.5" />
      {t("escalatedTag")}
    </span>
  );
}

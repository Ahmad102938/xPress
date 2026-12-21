import {
  ArrowRight,
  CalendarCheck,
  CircleCheck,
  Eye,
  FilePen,
  Headset,
  Info,
  PauseCircle,
  PenLine,
  Store,
  type LucideIcon,
} from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import type { ProfileStateKey, ShopProfileState } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { StatusBadge, type Tone } from "@/features/portal-shell/ui/status-badge";

const STATE: Record<ProfileStateKey, { icon: LucideIcon; tone: Tone; box: string }> = {
  draft: { icon: FilePen, tone: "warning", box: "border-amber/60 bg-warning-bg" },
  in_review: { icon: Eye, tone: "info", box: "border-line bg-tint-blue-soft" },
  changes_requested: { icon: PenLine, tone: "warning", box: "border-amber/60 bg-warning-bg" },
  approved: { icon: CircleCheck, tone: "success", box: "border-green-accent/40 bg-tint-green" },
  paused: { icon: PauseCircle, tone: "neutral", box: "border-line bg-page" },
};

/**
 * Profile state banner (docs/specs/shop-partner-p1.md §14.3, U1): replaces the listing banner on real
 * shop dashboards, with the same layout and tokens. Five states, each with icon and text; the staff
 * reason for changes requested and paused; "Verified on <date>" or "Registered partner" (§7.1).
 */
export function ProfileStateBanner({
  profile,
  continueHref,
  helpHref,
  progress,
}: {
  profile: ShopProfileState;
  continueHref: string;
  helpHref: string;
  /** S-UI1: required checklist steps done / total, shown as a line and a bar. */
  progress?: { done: number; total: number };
}) {
  const t = useTranslations("portal.profileState");
  const tDir = useTranslations("portal.shop.directory");
  const percent = progress?.total ? Math.round((progress.done / progress.total) * 100) : 100;
  const dir = profile.directory;
  const format = useFormatter();
  const { icon: Icon, tone, box } = STATE[profile.state];
  const showReason =
    (profile.state === "changes_requested" || profile.state === "paused") && profile.reason;
  return (
    <section
      aria-labelledby="profile-state-title"
      className={cn(
        "flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center",
        box,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        <span
          aria-hidden="true"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-panel/70 text-ink"
        >
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id="profile-state-title" className="text-sm font-semibold text-ink">
              {t(`${profile.state}.title`)}
            </h2>
            <StatusBadge tone={tone} icon={Icon} label={t(`states.${profile.state}`)} />
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink">
              <CalendarCheck aria-hidden="true" className="size-3.5" />
              {profile.verifiedOn
                ? t("verifiedOn", { date: f.date(format, profile.verifiedOn) })
                : t("registered")}
            </span>
          </div>
          <p className="mt-0.5 text-[13px] text-ink/80">{t(`${profile.state}.body`)}</p>
          {profile.state === "in_review" && profile.escalated && (
            <p className="mt-1 text-[13px] font-semibold text-ink">{t("escalated")}</p>
          )}
          {progress && progress.done < progress.total && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-xs font-semibold text-ink tabular-nums">
                {t("steps", { done: progress.done, total: progress.total })}
              </span>
              <span
                aria-hidden="true"
                className="h-1.5 w-32 overflow-hidden rounded-full bg-panel ring-1 ring-line"
              >
                <span className="block h-full bg-brand-blue" style={{ width: `${percent}%` }} />
              </span>
            </div>
          )}
          {dir && (
            <p className="mt-2 flex items-start gap-1.5 text-[13px] text-ink">
              {dir.listed ? (
                <Store aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-green-ink" />
              ) : (
                <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-body" />
              )}
              <span>
                {dir.listed
                  ? dir.onMap
                    ? tDir("listedOnMap")
                    : tDir("listed")
                  : tDir("notListed")}
              </span>
            </p>
          )}
          {showReason && (
            <p className="mt-1 text-[13px] font-semibold break-words whitespace-pre-line text-ink">
              {t("reason", { reason: profile.reason ?? "" })}
            </p>
          )}
        </div>
      </div>
      {(profile.state === "draft" || profile.state === "changes_requested") && (
        <Link
          href={continueHref}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-brand-blue px-4 text-sm font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none pointer-fine:min-h-10"
        >
          {t("continue")}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      )}
      {profile.state === "paused" && (
        <Link
          href={helpHref}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-panel px-4 text-sm font-semibold text-ink ring-1 ring-line hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-fine:min-h-10"
        >
          <Headset aria-hidden="true" className="size-4" />
          {t("contactSupport")}
        </Link>
      )}
    </section>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CircleCheck,
  Clock,
  Eye,
  FileClock,
  Hourglass,
  Inbox,
  PenLine,
  Pill,
  Stethoscope,
  TriangleAlert,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { PARTNER_TYPE_SLUGS } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { RoleChips } from "@/components/role-chips";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { auditPage, listStaff, queueCounts, type AuditRow } from "@/features/staff/data";
import { shopCounts, type ShopCountRow } from "@/features/shops/data";
import { ShopsCard } from "@/features/shops/components/shops-card";
import { ListingsCard } from "@/features/listings/components/listings-card";
import { AppointmentsCard } from "@/features/appointments/appointments-card";
import { appointmentList, summariseAppointments } from "@/features/appointments/data";
import { LISTING_READ_PERMISSIONS, listingCounts } from "@/features/listings/data";
import { waitingAge } from "@/lib/age";
import { card, primaryButton, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard");
  return { title: t("metaTitle") };
}

const STATUSES = ["submitted", "under_review", "needs_changes"] as const;
type Status = (typeof STATUSES)[number];
const TYPES = ["shop", "clinic", "independent_doctor"] as const;
const TYPE_ICONS = { shop: Pill, clinic: Building2, doctor: Stethoscope } as const;
const STATUS_ICONS: Record<Status, typeof Inbox> = {
  submitted: Inbox,
  under_review: Eye,
  needs_changes: PenLine,
};
/** Bar fills per stage. Each bar always sits next to its text label and number. */
const STATUS_BAR: Record<Status, string> = {
  submitted: "bg-brand-blue",
  under_review: "bg-teal",
  needs_changes: "bg-amber",
};

const TIME = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });

/**
 * Dashboard (§9.6). Real numbers only: open application counts per readable partner type and the
 * oldest waiting age (admin_queue_counts), and the latest audit events when the caller has
 * audit.read. No charts or trends until there is data behind them. Counts only, no PII.
 */
export default async function DashboardPage() {
  const staff = await requireStaff("dashboard.view");
  const t = await getTranslations("dashboard");
  const tTypes = await getTranslations("partnerTypes");
  const tAge = await getTranslations("age");
  const tAudit = await getTranslations("audit");
  const canAudit = staff.permissions.includes("audit.read");
  const canShops = staff.permissions.includes("partner.shop.read");
  const canListings = LISTING_READ_PERMISSIONS.some((p) => staff.permissions.includes(p));
  const canAppointments = staff.permissions.includes("partner.clinic.read");
  const [rows, activity, people, shops, listings] = await Promise.all([
    queueCounts(),
    canAudit ? auditPage({}).then((r) => r.slice(0, 6)) : Promise.resolve([] as AuditRow[]),
    canAudit && staff.permissions.includes("staff.read") ? listStaff() : Promise.resolve([]),
    canShops ? shopCounts() : Promise.resolve([] as ShopCountRow[]),
    canListings ? listingCounts() : Promise.resolve(null),
  ]);
  // Clinic visits (C7a list): today, upcoming, needs attention and the next few. No patient details.
  const appointments = canAppointments
    ? await Promise.all([appointmentList("all"), appointmentList("attention")]).then(
        ([all, att]) => (all && att ? summariseAppointments(all, att, new Date()) : null),
      )
    : undefined;
  const names = new Map(people.map((p) => [p.user_id, p.display_name]));

  const readable = TYPES.filter((type) =>
    staff.permissions.includes(`partner.${PARTNER_TYPE_SLUGS[type]}.read`),
  );
  const ageText = (iso: string | null | undefined) => {
    const age = waitingAge(iso ?? null);
    return age ? tAge(age.unit, { count: age.count }) : null;
  };

  const totals = Object.fromEntries(
    STATUSES.map((status) => [
      status,
      rows
        .filter((row) => row.status === status)
        .reduce((sum, row) => sum + Number(row.count ?? 0), 0),
    ]),
  ) as Record<Status, number>;
  const oldestOf = (filter: (row: (typeof rows)[number]) => boolean) =>
    rows
      .filter(filter)
      .map((row) => row.oldest_submitted_at)
      .filter((value): value is string => Boolean(value))
      .sort()[0];
  // On HCQ's side: submitted or under review. Needs changes waits on the partner.
  const waitingOnUs = totals.submitted + totals.under_review;
  const oldestOnUs = oldestOf((row) => row.status === "submitted" || row.status === "under_review");
  const oldestRow = rows.find((row) => row.oldest_submitted_at === oldestOnUs);
  const reviewHref = oldestRow ? `/queues/${PARTNER_TYPE_SLUGS[oldestRow.partner_type]}` : null;
  const oldestAny = ageText(oldestOf(() => true));
  const maxStage = Math.max(1, ...STATUSES.map((s) => totals[s]));

  const actionLabel = (action: string) => {
    const key = `actions.${action}`;
    return tAudit.has(key as never) ? tAudit(key as never) : action;
  };

  return (
    <StaffShell staff={staff}>
      <PageHeader
        title={t("greeting", { name: staff.displayName })}
        description={t("subtitle")}
        actions={
          <p className="inline-flex items-center gap-1.5 text-sm text-body">
            <Clock aria-hidden="true" className="size-4" />
            {t("updated", { time: TIME.format(new Date()) })}
          </p>
        }
      />
      <div className="mt-3">
        <RoleChips roles={staff.roles} label={t("rolesLabel")} />
      </div>

      {readable.length === 0 ? (
        <div className={cn(card, "mt-4 p-4 md:mt-6 md:p-6")}>
          <p className="text-body">{t("noQueues")}</p>
        </div>
      ) : (
        <>
          {/* Attention banner */}
          {waitingOnUs > 0 ? (
            <div
              role="status"
              className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber/60 bg-warning-bg p-4 sm:flex-nowrap sm:gap-4 sm:p-5 md:mt-6"
            >
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber text-on-amber">
                <TriangleAlert aria-hidden="true" className="size-6" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-ink">{t("attentionTitle", { count: waitingOnUs })}</p>
                {ageText(oldestOnUs) && (
                  <p className="mt-0.5 text-sm text-ink">
                    {t("attentionBody", { age: ageText(oldestOnUs) ?? "" })}
                  </p>
                )}
              </div>
              {reviewHref && (
                <Link href={reviewHref} className={cn(primaryButton, "w-full sm:w-auto")}>
                  {t("reviewNow")}
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              )}
            </div>
          ) : (
            <div
              role="status"
              className="mt-4 flex items-center gap-4 rounded-2xl border border-green-accent/40 bg-tint-green p-4 sm:p-5 md:mt-6"
            >
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-panel text-green-ink">
                <CircleCheck aria-hidden="true" className="size-6" />
              </span>
              <div>
                <p className="font-bold text-green-ink">{t("allClearTitle")}</p>
                <p className="mt-0.5 text-sm text-ink">{t("allClearBody")}</p>
              </div>
            </div>
          )}

          {/* KPI cards */}
          <section aria-label={t("kpiLabel")} className="mt-4 md:mt-6">
            <ul className="grid grid-cols-2 gap-3.5 md:gap-6 lg:grid-cols-4">
              {(
                [
                  [
                    "kpiWaiting",
                    "kpiWaitingHint",
                    String(totals.submitted),
                    Inbox,
                    "bg-tint-blue text-brand-blue",
                  ],
                  [
                    "kpiReview",
                    "kpiReviewHint",
                    String(totals.under_review),
                    Eye,
                    "bg-[#e6f7f7] text-[#0b7a79]",
                  ],
                  [
                    "kpiChanges",
                    "kpiChangesHint",
                    String(totals.needs_changes),
                    PenLine,
                    "bg-tint-cream text-warning",
                  ],
                  [
                    "kpiOldest",
                    "kpiOldestHint",
                    oldestAny ?? "—",
                    Hourglass,
                    "bg-[#f1eefe] text-[#5b3fd1]",
                  ],
                ] as const
              ).map(([label, hint, value, Icon, tile]) => (
                <li key={label} className={cn(card, "flex flex-col p-3.5 sm:p-5")}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold tracking-wide text-body uppercase">
                      {t(label)}
                    </p>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex size-8 shrink-0 items-center justify-center rounded-lg md:size-9",
                        tile,
                      )}
                    >
                      <Icon className="size-[18px]" />
                    </span>
                  </div>
                  <p
                    className={cn(
                      "mt-1 font-bold tracking-tight text-ink md:mt-2",
                      label === "kpiOldest" ? "text-xl sm:text-2xl" : "text-3xl sm:text-4xl",
                    )}
                  >
                    {value}
                  </p>
                  <p className="mt-auto pt-1 text-xs text-body sm:text-sm md:pt-2">{t(hint)}</p>
                </li>
              ))}
            </ul>
          </section>

          {/* Pipeline + activity */}
          <div className={cn("mt-4 grid gap-3.5 md:mt-6 md:gap-6", canAudit && "lg:grid-cols-3")}>
            <section
              aria-labelledby="pipeline-title"
              className={cn(card, "p-4 sm:p-6", canAudit && "lg:col-span-2")}
            >
              <h2 id="pipeline-title" className="text-lg font-bold">
                {t("pipelineTitle")}
              </h2>
              <p className="mt-0.5 text-sm text-body">{t("pipelineBody")}</p>
              <ol className="mt-3.5 space-y-3 md:mt-5 md:space-y-4">
                {STATUSES.map((status, index) => {
                  const Icon = STATUS_ICONS[status];
                  const value = totals[status];
                  return (
                    <li key={status} className="flex items-center gap-3 sm:gap-4">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-tint-blue-soft text-sm font-bold text-deep-blue ring-1 ring-line">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <p className="inline-flex items-center gap-2 font-semibold text-ink">
                            <Icon aria-hidden="true" className="size-4 text-body" />
                            {t(status)}
                          </p>
                          <p className="text-lg font-bold tabular-nums">{value}</p>
                        </div>
                        <div className="mt-2 h-2 rounded-full bg-page" aria-hidden="true">
                          <div
                            className={cn(
                              "h-2 rounded-full motion-safe:transition-[width]",
                              STATUS_BAR[status],
                            )}
                            style={{
                              width: `${value === 0 ? 0 : Math.max(4, (value / maxStage) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>

            {canAudit && (
              <section
                aria-labelledby="activity-title"
                className={cn(card, "flex flex-col p-4 sm:p-6")}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 id="activity-title" className="text-lg font-bold">
                    {t("activityTitle")}
                  </h2>
                  <FileClock aria-hidden="true" className="size-5 text-body" />
                </div>
                {activity.length === 0 ? (
                  <p className="mt-3 text-sm text-body md:mt-4">{t("activityEmpty")}</p>
                ) : (
                  <ol className="mt-3 space-y-3 md:mt-4 md:space-y-4">
                    {activity.map((event) => {
                      const who = event.actor_id ? names.get(event.actor_id) : null;
                      const raw = waitingAge(event.created_at);
                      const age =
                        raw && !(raw.unit === "minutes" && raw.count < 1)
                          ? ageText(event.created_at)
                          : null;
                      return (
                        <li key={event.id} className="relative flex gap-3">
                          <span
                            aria-hidden="true"
                            className="mt-1.5 size-2.5 shrink-0 rounded-full bg-brand-blue ring-4 ring-tint-blue"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold [overflow-wrap:anywhere] text-ink">
                              {actionLabel(event.action)}
                            </p>
                            <p className="text-xs text-body">
                              {who ? `${t("activityBy", { name: who })} · ` : ""}
                              {age ? t("ago", { age }) : t("justNow")}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
                <Link href="/audit" className={cn(textLink, "mt-auto self-start pt-3 md:pt-4")}>
                  {t("viewAudit")}
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </section>
            )}
          </div>

          {/* Shop profiles (P1, D15) */}
          {appointments !== undefined && <AppointmentsCard summary={appointments} />}
          {canShops && <ShopsCard counts={shops} />}
          {listings && <ListingsCard counts={listings} />}

          {/* Queue cards */}
          <section aria-labelledby="queues-title" className="mt-5 md:mt-8">
            <h2 id="queues-title" className="text-lg font-bold">
              {t("queuesTitle")}
            </h2>
            <p className="mt-0.5 text-sm text-body">{t("queuesBody")}</p>
            <ul className="mt-3 grid gap-3.5 md:mt-4 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
              {readable.map((type) => {
                const slug = PARTNER_TYPE_SLUGS[type];
                const Icon = TYPE_ICONS[slug];
                const mine = rows.filter((row) => row.partner_type === type);
                const count = (status: string) =>
                  Number(mine.find((row) => row.status === status)?.count ?? 0);
                const open = STATUSES.reduce((sum, s) => sum + count(s), 0);
                const oldest = ageText(oldestOf((row) => row.partner_type === type));
                return (
                  <li key={type} className={cn(card, "flex flex-col p-4 md:p-5")}>
                    <div className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                      >
                        <Icon className="size-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold text-ink">{tTypes(slug)}</h3>
                        <p className="text-sm text-body">{t(`queueHint.${slug}`)}</p>
                      </div>
                      <p className="text-right">
                        <span className="block text-2xl font-bold text-ink tabular-nums">
                          {open}
                        </span>
                        <span className="text-xs font-semibold tracking-wide text-body uppercase">
                          {t("openLabel")}
                        </span>
                      </p>
                    </div>
                    <dl className="mt-3 grid grid-cols-3 gap-2 text-center md:mt-4">
                      {STATUSES.map((status) => (
                        <div
                          key={status}
                          className="flex flex-col justify-between rounded-lg bg-tint-blue-soft px-1 py-2 ring-1 ring-line"
                        >
                          <dt className="text-xs leading-tight font-semibold text-body md:text-[11px]">
                            {t(status)}
                          </dt>
                          <dd className="mt-0.5 text-lg font-bold text-ink tabular-nums">
                            {count(status)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-3 text-sm text-body md:mt-4">
                      {t("oldest")}:{" "}
                      <span className="font-semibold text-ink">{oldest ?? t("oldestNone")}</span>
                    </p>
                    <Link
                      href={`/queues/${slug}`}
                      aria-label={t("openQueue", { type: tTypes(slug) })}
                      className={cn(
                        textLink,
                        "mt-3 justify-center rounded-lg bg-tint-blue-soft ring-1 ring-line hover:bg-tint-blue hover:no-underline",
                      )}
                    >
                      {t("openQueueShort")}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <p className="mt-6 border-t border-line pt-3 text-xs text-body md:mt-10 md:pt-4">
        {t("footer")}
      </p>
    </StaffShell>
  );
}

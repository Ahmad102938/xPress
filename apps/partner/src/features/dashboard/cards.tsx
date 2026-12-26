import {
  ArrowRight,
  BadgeCheck,
  Building2,
  Bell,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleUserRound,
  Clock,
  FileText,
  IndianRupee,
  MapPin,
  RefreshCw,
  Stethoscope,
  TriangleAlert,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import {
  appointmentHref,
  appointmentListHref,
  normaliseReference,
  type AppointmentSide,
} from "@/features/appointments/links";
import { StatusBadge } from "@/features/appointments/status-badge";
import { reasonKey } from "@/features/portal-shell/directory-status-card";
import { Card } from "@/features/portal-shell/ui/card";
import * as loaders from "./loaders";
import { istDay, needsYou, summariseTeam, todayHours, type Need } from "./summary";

type Props = { ws: string };
/** Cards shared by the clinic (D1) and doctor (D2) dashboards take the side, which picks the list and words. */
type SideProps = Props & { side: AppointmentSide };
/** The cards lay out their own padding so lists can run edge to edge (the Card body pads by default). */
export const FLUSH = "px-0 pb-0 sm:px-0 sm:pb-0";
export const ist = { timeZone: "Asia/Kolkata" } as const;
export const rowLink =
  "group flex min-h-12 items-center gap-3 px-4 py-2.5 hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset sm:px-5";
export const cardLink =
  "inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none";

export function MoreLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className={cardLink}>
      {label}
      <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  );
}

/** §10.4: a card whose read failed says so and offers a reload; the rest of the page is unaffected. */
export async function CardError({ ws }: Props) {
  const t = await getTranslations("portal.clinicDashboard");
  return (
    <p className="flex flex-wrap items-center gap-x-2 px-4 pb-5 text-sm text-body sm:px-5">
      {t("loadError")}
      <Link href={workspaceHref(ws, "")} className={cardLink}>
        <RefreshCw aria-hidden="true" className="size-4" />
        {t("retry")}
      </Link>
    </p>
  );
}

// ---------------------------------------------------------------- Needs you

export async function NeedsYouCard({ ws }: Props) {
  const [profile, visits, doctors, transfer] = await Promise.all([
    loaders.profile(ws),
    loaders.visits(ws),
    loaders.doctors(ws),
    loaders.transfer(ws),
  ]);
  const t = await getTranslations("portal.clinicDashboard.needs");
  const { items, complete } = needsYou({ profile, visits, doctors, transfer });
  if (items.length === 0)
    return complete ? (
      <p className="flex items-center gap-2 rounded-2xl border border-green-accent/40 bg-tint-green px-4 py-3 text-sm font-semibold text-green-ink sm:px-5">
        <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
        {t("allSet")}
      </p>
    ) : null;
  const shown = items.slice(0, 6);
  const text = (n: Need) =>
    n.kind === "doctorNotBookable"
      ? t("doctorNotBookable", { name: n.name ?? "", reason: t(`reasons.${n.reason ?? "other"}`) })
      : visits.ok && visits.data.truncated && n.kind === "visitsAttention"
        ? t("visitsAttentionMore", { count: n.count ?? 0 })
        : t(n.kind, { count: n.count ?? 0 });
  return (
    <section
      aria-labelledby="needs-you-title"
      className="overflow-hidden rounded-2xl border border-warning bg-warning-bg"
    >
      <h2
        id="needs-you-title"
        className="flex items-center gap-2 px-4 pt-4 pb-2 text-base font-bold text-ink sm:px-5"
      >
        <TriangleAlert aria-hidden="true" className="size-5 text-warning" />
        {t("title", { count: items.length })}
      </h2>
      <ul className="divide-y divide-warning/30 border-t border-warning/30">
        {shown.map((n, i) => (
          <li key={`${n.kind}-${i}`}>
            <Link href={workspaceHref(ws, n.segment)} className={cn(rowLink, "hover:bg-panel/60")}>
              <span className="min-w-0 flex-1 text-sm font-medium text-ink">{text(n)}</span>
              <span className="hidden shrink-0 text-sm font-semibold text-brand-blue sm:inline">
                {t(`fix.${n.kind}`)}
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-body" />
            </Link>
          </li>
        ))}
      </ul>
      {items.length > shown.length && (
        <p className="border-t border-warning/30 px-4 py-2 text-sm text-body sm:px-5">
          {t("more", { count: items.length - shown.length })}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Today and this week

export async function TodayCard({ ws, side }: SideProps) {
  const [v, t, format] = await Promise.all([
    loaders.visits(ws),
    getTranslations("portal.clinicDashboard.today"),
    getFormatter(),
  ]);
  const title = t("title", {
    date: format.dateTime(new Date(), { weekday: "long", day: "numeric", month: "short", ...ist }),
  });
  const list = appointmentListHref(ws, side);
  const action = <MoreLink href={list} label={t(side === "clinic" ? "seeAll" : "seeAllDoctor")} />;
  if (!v.ok)
    return (
      <Card bodyClassName={FLUSH} id="today" title={title} icon={CalendarCheck} action={action}>
        <CardError ws={ws} />
      </Card>
    );
  const s = v.data;
  const plus = (n: number) => (s.truncated ? `${n}+` : String(n));
  const tiles = [
    {
      key: "total",
      value: s.counts.total,
      Icon: CalendarCheck,
      tone: "bg-tint-blue-soft text-deep-blue",
    },
    {
      key: "checkedIn",
      value: s.counts.checkedIn,
      Icon: UserCheck,
      tone: "bg-tint-blue text-deep-blue",
    },
    {
      key: "completed",
      value: s.counts.completed,
      Icon: BadgeCheck,
      tone: "bg-tint-green text-green-ink",
    },
    {
      key: "noShow",
      value: s.counts.noShow,
      Icon: UserX,
      tone: s.counts.noShow > 0 ? "bg-warning-bg text-ink" : "bg-page text-body",
    },
  ] as const;
  const time = (iso: string) =>
    format.dateTime(new Date(iso), { hour: "numeric", minute: "2-digit", ...ist });
  const max = Math.max(1, ...s.week.map((d) => d.count));
  return (
    <Card bodyClassName={FLUSH} id="today" title={title} icon={CalendarCheck} action={action}>
      <div className="grid gap-5 px-4 pb-5 sm:px-5">
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          {tiles.map(({ key, value, Icon, tone }) => (
            <li key={key}>
              <Link
                href={list}
                aria-label={t(`tilesLabel.${key}`, { count: value })}
                className={cn(
                  "flex min-h-20 flex-col justify-between rounded-xl p-3 ring-1 ring-line hover:ring-brand-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                  tone,
                )}
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                  <Icon aria-hidden="true" className="size-4" />
                  {t(`tiles.${key}`)}
                </span>
                <span className="text-3xl font-extrabold text-ink tabular-nums">{plus(value)}</span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="grid gap-5 lg:grid-cols-5">
          <section aria-labelledby="next-up-title" className="min-w-0 lg:col-span-3">
            <h3 id="next-up-title" className="text-sm font-semibold text-ink">
              {t("nextTitle")}
            </h3>
            {s.next.length === 0 ? (
              <p className="mt-2 rounded-xl bg-page px-3 py-4 text-sm text-body">
                {t("nextEmpty")}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-line rounded-xl ring-1 ring-line">
                {s.next.map((a) => (
                  <li key={a.id}>
                    <Link
                      href={appointmentHref(ws, side, a.reference)}
                      className={cn(rowLink, "px-3 sm:px-3")}
                    >
                      <span className="shrink-0 self-start font-bold whitespace-nowrap text-ink tabular-nums sm:w-20 sm:self-center">
                        {time(a.startsAt)}
                      </span>
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="font-semibold break-words text-ink sm:truncate">
                          {a.patientName}
                        </span>
                        <span className="truncate text-xs text-body">
                          {`${side === "clinic" ? a.doctorName : a.clinicName} · ${
                            istDay(a.startsAt) === s.today
                              ? t("todayShort")
                              : format.dateTime(new Date(a.startsAt), {
                                  weekday: "short",
                                  day: "numeric",
                                  month: "short",
                                  ...ist,
                                })
                          }`}
                        </span>
                        <span className="mt-0.5 sm:hidden">
                          <StatusBadge status={a.status} />
                        </span>
                      </span>
                      <span className="hidden shrink-0 sm:inline-flex">
                        <StatusBadge status={a.status} />
                      </span>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-body" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="week-title" className="min-w-0 lg:col-span-2">
            <h3
              id="week-title"
              className="flex items-baseline justify-between gap-2 text-sm font-semibold text-ink"
            >
              {t("weekTitle")}
              <span className="text-xs font-normal text-body">
                {t("weekTotal", { count: s.weekTotal, more: s.truncated ? "+" : "" })}
              </span>
            </h3>
            <ol className="mt-2 grid h-40 grid-cols-7 items-end gap-1 rounded-xl p-2 ring-1 ring-line sm:gap-2">
              {s.week.map((d, i) => {
                const date = new Date(`${d.day}T12:00:00+05:30`);
                const full = format.dateTime(date, {
                  weekday: "long",
                  day: "numeric",
                  month: "short",
                  ...ist,
                });
                return (
                  <li key={d.day} className="h-full">
                    <Link
                      href={appointmentListHref(ws, side, "upcoming", i === 0 ? null : d.day)}
                      aria-label={t("dayLabel", { day: full, count: d.count })}
                      className="flex h-full flex-col items-center justify-end gap-1 rounded-md hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                    >
                      <span className="text-xs font-bold text-ink tabular-nums">{d.count}</span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "w-full max-w-8 rounded-t-md",
                          d.count === 0
                            ? "bg-line"
                            : i === 0
                              ? "bg-brand-blue"
                              : "bg-brand-blue/60",
                        )}
                        style={{
                          height: `${d.count === 0 ? 4 : Math.max(10, (d.count / max) * 88)}px`,
                        }}
                      />
                      <span
                        aria-hidden="true"
                        className={cn("text-[11px]", i === 0 ? "font-bold text-ink" : "text-body")}
                      >
                        {format.dateTime(date, { weekday: "narrow", ...ist })}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- Doctors

/** D1: a clinic's doctors; D2: a doctor's clinics (same readiness reasons, §10.1). */
export async function DoctorsCard({ ws, side = "clinic" }: Props & { side?: AppointmentSide }) {
  const clinicSide = side === "clinic";
  const [d, t, format] = await Promise.all([
    clinicSide ? loaders.doctors(ws) : loaders.clinics(ws),
    getTranslations(
      clinicSide ? "portal.clinicDashboard.doctors" : "portal.doctorDashboard.clinics",
    ),
    getFormatter(),
  ]);
  const action = (
    <MoreLink
      href={workspaceHref(ws, clinicSide ? "clinic/doctors" : "doctor/clinics")}
      label={t("manage")}
    />
  );
  if (!d.ok)
    return (
      <Card
        bodyClassName={FLUSH}
        id={clinicSide ? "doctors" : "clinics"}
        title={t("title")}
        icon={clinicSide ? Stethoscope : Building2}
        action={action}
      >
        <CardError ws={ws} />
      </Card>
    );
  const s = d.data;
  const stats = [
    { key: "active", value: s.active, href: clinicSide ? "clinic/doctors" : "doctor/clinics" },
    {
      key: "waitingForYou",
      value: s.waitingForYou,
      href: clinicSide ? "clinic/doctors" : "doctor/clinics",
    },
    {
      key: "waitingForHcq",
      value: s.waitingForHcq,
      href: clinicSide ? "clinic/doctors" : "doctor/clinics",
    },
  ] as const;
  return (
    <Card
      bodyClassName={FLUSH}
      id={clinicSide ? "doctors" : "clinics"}
      title={t("title")}
      icon={clinicSide ? Stethoscope : Building2}
      action={action}
    >
      <ul className="grid grid-cols-3 gap-2 px-4 sm:px-5">
        {stats.map(({ key, value, href }) => (
          <li key={key}>
            <Link
              href={workspaceHref(ws, href)}
              className={cn(
                "flex min-h-11 flex-col rounded-lg px-2.5 py-2 ring-1 ring-line hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                key === "waitingForYou" && value > 0 && "bg-warning-bg ring-warning/50",
              )}
            >
              <span className="text-xl font-extrabold text-ink tabular-nums">{value}</span>
              <span className="text-xs leading-tight text-body">{t(`stats.${key}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {s.rows.length === 0 ? (
        <p className="px-4 pt-3 pb-5 text-sm text-body sm:px-5">{t("empty")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {s.rows.slice(0, 6).map((r) => (
            <li key={r.linkId}>
              <Link
                href={workspaceHref(
                  ws,
                  r.reason && r.reason !== "other"
                    ? clinicSide
                      ? "clinic/schedule"
                      : "doctor/availability"
                    : clinicSide
                      ? "clinic/doctors"
                      : "doctor/clinics",
                )}
                className={rowLink}
              >
                <CircleUserRound
                  aria-hidden="true"
                  className="size-8 shrink-0 text-brand-blue/70"
                />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-semibold text-ink">{r.name}</span>
                  {r.speciality && (
                    <span className="truncate text-xs text-body">{r.speciality}</span>
                  )}
                </span>
                {r.reason === null ? (
                  <span className="inline-flex shrink-0 flex-col items-end text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-green-ink">
                      <CheckCircle2 aria-hidden="true" className="size-3.5" />
                      {t("ready")}
                    </span>
                    {r.feePaise !== null && (
                      <span className="text-body">
                        {format.number(r.feePaise / 100, {
                          style: "currency",
                          currency: "INR",
                          maximumFractionDigits: 0,
                        })}
                      </span>
                    )}
                  </span>
                ) : (
                  <span
                    className={cn(
                      "inline-flex max-w-[45%] shrink-0 items-center gap-1 text-right text-xs font-semibold",
                      r.reason === "startsLater" ? "text-body" : "text-ink",
                    )}
                  >
                    {r.reason !== "startsLater" && (
                      <TriangleAlert
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-warning"
                      />
                    )}
                    {t(`reasons.${r.reason}`)}
                  </span>
                )}
                <ChevronRight
                  aria-hidden="true"
                  className="hidden size-4 shrink-0 text-body sm:block"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {s.rows.length > 6 && (
        <p className="px-4 pb-4 text-sm text-body sm:px-5">
          {t("more", { count: s.rows.length - 6 })}
        </p>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Clinic setup

export async function SetupCard({ ws }: Props) {
  const [hours, profile, team, listing, t, format] = await Promise.all([
    loaders.hours(ws),
    loaders.profile(ws),
    loaders.team(ws),
    loaders.listing(ws),
    getTranslations("portal.clinicDashboard.setup"),
    getFormatter(),
  ]);
  const tDir = await getTranslations("portal.directoryStatus");
  const day = (iso: string) =>
    format.dateTime(new Date(`${iso}T12:00:00+05:30`), {
      day: "numeric",
      month: "short",
      year: "numeric",
      ...ist,
    });
  type Row = {
    key: string;
    Icon: typeof Clock;
    label: string;
    value: string;
    /** Extra lines under the value (why the clinic is not visible to patients). */
    notes?: string[];
    warn?: boolean;
    ok?: boolean;
    seg: string;
  };
  const rows: Row[] = [];
  if (hours.ok) {
    const h = todayHours(hours.data, new Date());
    rows.push({
      key: "hours",
      Icon: Clock,
      label: t("hours"),
      seg: "clinic/schedule",
      ok: h.kind === "open",
      value:
        h.kind === "open"
          ? [
              t("openToday", { from: h.from, to: h.to }),
              ...h.breaks.map((b) => t("break", { from: b.from, to: b.to })),
            ].join(" ")
          : h.kind === "closedTemporarily"
            ? t("closedTemporarily")
            : t("closedToday"),
      warn: h.kind === "closedTemporarily",
    });
  } else
    rows.push({
      key: "hours",
      Icon: Clock,
      label: t("hours"),
      value: t("unknown"),
      seg: "clinic/schedule",
    });
  if (profile.ok) {
    const p = profile.data;
    const pending = p.changes.filter((c) => c.status === "pending").length;
    rows.push({
      key: "profile",
      Icon: FileText,
      label: t("profile"),
      seg: "clinic/profile",
      warn: p.review.state === "changes_requested",
      ok: p.review.state === "approved" && pending === 0,
      value: pending > 0 ? t("changesWithHcq", { count: pending }) : t(`review.${p.review.state}`),
    });
    const l = p.licence;
    rows.push({
      key: "licence",
      Icon: BadgeCheck,
      label: t("licence"),
      seg: "clinic/profile",
      warn: l.status === "expired" || l.status === "due_soon",
      ok: l.status === "valid" || l.status === "no_expiry",
      value:
        l.status === "valid" && l.expiresOn
          ? t("licenceValid", { date: day(l.expiresOn) })
          : l.status === "due_soon" && l.expiresOn
            ? t("licenceDueSoon", { date: day(l.expiresOn) })
            : t(`licenceStatus.${l.status}`),
    });
  } else
    rows.push({
      key: "profile",
      Icon: FileText,
      label: t("profile"),
      value: t("unknown"),
      seg: "clinic/profile",
    });
  if (team.ok) {
    const s = summariseTeam(team.data);
    rows.push({
      key: "team",
      Icon: Users,
      label: t("team"),
      seg: "clinic/team",
      value: [
        t("members", { count: s.active }),
        s.invited > 0 ? t("invited", { count: s.invited }) : null,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  } else
    rows.push({
      key: "team",
      Icon: Users,
      label: t("team"),
      value: t("unknown"),
      seg: "clinic/team",
    });
  rows.push({
    key: "directory",
    Icon: MapPin,
    label: t("directory"),
    seg: "clinic/profile",
    ok: listing?.listed === true,
    warn: listing !== null && !listing.listed,
    value: !listing
      ? t("directoryChecking")
      : listing.listed
        ? listing.onMap
          ? t("directoryLiveMap")
          : t("directoryLive")
        : t("directoryHidden"),
    notes:
      listing && !listing.listed
        ? [...new Set(listing.reasons.map(reasonKey))].map((r) => tDir(`reasons.${r}`))
        : undefined,
  });
  return (
    <Card bodyClassName={FLUSH} id="setup" title={t("title")} icon={CalendarClock}>
      <ul className="divide-y divide-line border-t border-line">
        {rows.map((r) => (
          <li key={r.key}>
            <Link href={workspaceHref(ws, r.seg)} className={rowLink}>
              <r.Icon aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
              <span className="grid min-w-0 flex-1 gap-0.5 sm:grid-cols-[8rem_1fr] sm:items-center sm:gap-3">
                <span className="text-sm text-body">{r.label}</span>
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-ink">
                  {r.warn ? (
                    <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
                  ) : r.ok ? (
                    <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-green-ink" />
                  ) : null}
                  <span className="min-w-0 break-words">{r.value}</span>
                </span>
                {r.notes && r.notes.length > 0 && (
                  <ul className="grid list-disc gap-0.5 pl-5 text-xs text-body sm:col-start-2">
                    {r.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                )}
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-body" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- Money

export async function MoneyCard({ ws }: Props) {
  const [st, t, format] = await Promise.all([
    loaders.statements(ws),
    getTranslations("portal.clinicDashboard.money"),
    getFormatter(),
  ]);
  const action = <MoreLink href={workspaceHref(ws, "earnings")} label={t("seeAll")} />;
  const rupees = (paise: number) =>
    format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  if (!st.ok)
    return (
      <Card bodyClassName={FLUSH} id="money" title={t("title")} icon={IndianRupee} action={action}>
        <CardError ws={ws} />
      </Card>
    );
  const latest = [...st.data].sort((a, b) => b.weekStart.localeCompare(a.weekStart))[0];
  return (
    <Card bodyClassName={FLUSH} id="money" title={t("title")} icon={IndianRupee} action={action}>
      {!latest ? (
        <p className="px-4 pb-5 text-sm text-body sm:px-5">{t("empty")}</p>
      ) : (
        <div className="grid gap-3 px-4 pb-5 sm:px-5">
          <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-ink">
              {t("week", {
                date: format.dateTime(new Date(`${latest.weekStart}T12:00:00+05:30`), {
                  day: "numeric",
                  month: "short",
                  ...ist,
                }),
              })}
            </span>
            <span
              className={cn(
                "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold",
                latest.status === "settled"
                  ? "bg-tint-green text-green-ink"
                  : "bg-tint-blue text-deep-blue",
              )}
            >
              {t(`status.${latest.status}`)}
            </span>
          </p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["visits", String(latest.visits)],
                ["fees", rupees(latest.feesPaise)],
                ["platformFee", rupees(latest.platformFeePaise)],
                ["due", rupees(latest.amountDuePaise)],
              ] as const
            ).map(([k, v]) => (
              <div
                key={k}
                className={cn(
                  "rounded-lg px-3 py-2 ring-1 ring-line",
                  k === "due" && "bg-tint-blue-soft",
                )}
              >
                <dt className="text-xs text-body">{t(k)}</dt>
                <dd className="text-lg font-bold text-ink tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Updates

export async function UpdatesCard({ ws, side }: SideProps) {
  const [n, t, tk, format] = await Promise.all([
    loaders.notices(ws),
    getTranslations("portal.clinicDashboard.updates"),
    getTranslations("portal.notices.kinds"),
    getFormatter(),
  ]);
  const action = <MoreLink href={workspaceHref(ws, "notifications")} label={t("seeAll")} />;
  if (!n.ok)
    return (
      <Card bodyClassName={FLUSH} id="updates" title={t("title")} icon={Bell} action={action}>
        <CardError ws={ws} />
      </Card>
    );
  const unread = n.data.filter((x) => x.unread);
  const now = new Date();
  return (
    <Card
      bodyClassName={FLUSH}
      id="updates"
      title={t("title", { count: unread.length })}
      icon={Bell}
      action={action}
    >
      {unread.length === 0 ? (
        <p className="px-4 pb-5 text-sm text-body sm:px-5">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {unread.slice(0, 4).map((x) => {
            const ref = x.kind.startsWith("appointment_") ? normaliseReference(x.reference) : null;
            return (
              <li key={x.id}>
                <Link
                  href={ref ? appointmentHref(ws, side, ref) : workspaceHref(ws, "notifications")}
                  className={rowLink}
                >
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-brand-blue" />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-sm font-semibold text-ink">{tk(x.kind)}</span>
                    <span className="truncate text-xs text-body">
                      {[x.reference, format.relativeTime(new Date(x.createdAt), now)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-body" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {unread.length > 4 && (
        <p className="px-4 pb-4 text-sm text-body sm:px-5">
          {t("more", { count: unread.length - 4 })}
        </p>
      )}
    </Card>
  );
}

import {
  ArrowRight,
  Bell,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CalendarX,
  CheckCircle2,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  ClipboardList,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  UserCheck,
  UserX,
} from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { firstName } from "@acurexpress/core";
import { cn, LogoMark, RegisteredPartnerBadge, VerifiedBadge } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import type { PartnerAppointment, WorkspaceNotice } from "@/features/appointments/data";
import { cardHead } from "./card-head";
import {
  appointmentHref,
  appointmentListHref,
  normaliseReference,
  type AppointmentSide,
} from "@/features/appointments/links";
import { bookingOpen } from "@/features/booking/open";
import { reasonKey } from "@/features/portal-shell/directory-status-card";
import { CardError, ist } from "./cards";
import { CalendarTile } from "./calendar-tile";
import { MarkAllRead, ScheduleTabs } from "./doctor-home-client";
import type { Workspace } from "@/portal/types";
import * as loaders from "./loaders";
import {
  addDays,
  countByReference,
  dayPart,
  doctorNeeds,
  feesThisWeek,
  needsYou,
  summariseTeam,
  istDay,
  nextVisit,
  percentChange,
  sameDayLastWeek,
  scheduleFor,
  agendaOrder,
  doctorUpdates,
  todayHours,
  type DoctorUpdate,
  hourGrid,
  type DoctorNeed,
  type Need,
  type ScheduleDay,
} from "./summary";

/*
 * D2 redesign (docs/specs/doctor-d2-dashboard.md §8): a doctor's day at a glance. Every number comes from the
 * database through the loaders; these components only lay it out.
 */

type Props = { ws: string };
/**
 * UI-R2 (docs/specs/partner-ui-r2-clinic.md §6): every part serves the doctor (default) or a clinic. The side picks
 * the reads, the words and the links; the doctor's output is unchanged.
 */
type SideProps = Props & { side?: AppointmentSide };
/** The other party on a visit: the clinic for a doctor, the doctor for a clinic. */
const otherParty = (side: AppointmentSide, a: PartnerAppointment) =>
  side === "clinic" ? a.doctorName : a.clinicName;
type Format = Awaited<ReturnType<typeof getFormatter>>;

const panel = "min-w-0 rounded-2xl bg-panel ring-1 ring-line";
const focusRing =
  "focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-offset-2";

const rupees = (format: Format, paise: number) =>
  format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const time = (format: Format, iso: string) =>
  format.dateTime(new Date(iso), { hour: "numeric", minute: "2-digit", ...ist });
const dayDate = (day: string) => new Date(`${day}T12:00:00+05:30`);

/** Up to two initials, for the round name markers. */
export function initials(name: string): string {
  const parts = name
    .replace(/^(dr\.?|mr\.?|mrs\.?|ms\.?)\s+/i, "")
    .split(/\s+/)
    .filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

/** Status look for a visit: icon + words (never colour alone), a tint and an edge colour. */
const STATUS = {
  confirmed: {
    Icon: CalendarCheck,
    pill: "bg-tint-blue text-deep-blue",
    edge: "border-l-brand-blue",
    dot: "bg-tint-blue text-deep-blue",
  },
  checked_in: {
    Icon: UserCheck,
    pill: "bg-teal-50 text-teal-800",
    edge: "border-l-teal",
    dot: "bg-teal-50 text-teal-800",
  },
  completed: {
    Icon: CircleCheck,
    pill: "bg-tint-green text-green-ink",
    edge: "border-l-green-accent",
    dot: "bg-tint-green text-green-ink",
  },
  no_show: {
    Icon: UserX,
    pill: "bg-warning-bg text-amber-800",
    edge: "border-l-amber",
    dot: "bg-warning-bg text-amber-800",
  },
  cancelled: {
    Icon: CircleX,
    pill: "bg-red-50 text-red-800",
    edge: "border-l-slate-400",
    dot: "bg-page text-body",
  },
} as const;

async function StatusPill({ status }: { status: PartnerAppointment["status"] }) {
  const t = await getTranslations("portal.appointments");
  const s = STATUS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        s.pill,
      )}
    >
      <s.Icon aria-hidden="true" className="size-3.5" />
      {t(`status.${status}`)}
    </span>
  );
}

// ---------------------------------------------------------------- Hero

export async function DoctorHero({
  ws,
  side = "doctor",
  userName,
  reference,
  role,
}: SideProps & { userName: string | null; reference: string; role?: Workspace["role"] }) {
  const clinicSide = side === "clinic";
  // Each side reads only its own facts (the other side's reads resolve to nothing).
  const none = Promise.resolve(null);
  const [up, profile, clinics, timings, hours, doctors, listing, open, t, tPortal, format] =
    await Promise.all([
      loaders.upcoming(ws),
      clinicSide ? none : loaders.doctorProfile(ws),
      clinicSide ? none : loaders.clinics(ws),
      clinicSide ? none : loaders.doctorTimings(ws),
      clinicSide ? loaders.hours(ws) : none,
      clinicSide ? loaders.doctors(ws) : none,
      clinicSide ? loaders.listing(ws) : none,
      clinicSide ? bookingOpen() : none,
      getTranslations("portal.doctorHome"),
      getTranslations("portal"),
      getFormatter(),
    ]);
  const now = new Date();
  const today = istDay(now);
  const part = dayPart(now);
  const first = userName ? (firstName(userName) ?? userName) : null;
  const next = up.ok ? nextVisit(up.data.rows, now) : null;
  const mode = timings?.ok ? timings.data.consultMode : null;
  const verification = profile?.ok ? profile.data.verification : null;
  const dateLine = format.dateTime(now, {
    weekday: "long",
    day: "numeric",
    month: "short",
    ...ist,
  });
  // Phones show the date only: the clinic count and online status are on the cards below.
  const opening = hours?.ok ? todayHours(hours.data, now) : null;
  const extra = clinicSide
    ? [
        opening === null
          ? null
          : opening.kind === "open"
            ? tPortal("clinicDashboard.setup.openToday", { from: opening.from, to: opening.to })
            : opening.kind === "closedTemporarily"
              ? tPortal("clinicDashboard.setup.closedTemporarily")
              : tPortal("clinicDashboard.setup.closedToday"),
        doctors?.ok ? t("doctorsCount", { count: doctors.data.active }) : null,
        open === false ? t("onlineNotOpen") : null,
      ].filter(Boolean)
    : [
        clinics?.ok ? t("clinicsCount", { count: clinics.data.active }) : null,
        mode === "online" || mode === "both" ? t("onlineNotOpen") : null,
      ].filter(Boolean);
  const nextDay = next
    ? istDay(next.startsAt) === today
      ? t("today")
      : istDay(next.startsAt) === addDays(today, 1)
        ? t("tomorrow")
        : format.dateTime(new Date(next.startsAt), {
            weekday: "short",
            day: "numeric",
            month: "short",
            ...ist,
          })
    : null;
  return (
    <section
      aria-labelledby="doctor-hero-title"
      className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-blue to-deep-blue px-4 py-4 text-white sm:px-6 sm:pt-5 sm:pb-14"
    >
      {/* The A-CureXpress symbol as a faint white watermark (its fills turned white; the masks keep their own). */}
      <LogoMark className="pointer-events-none absolute -right-4 -bottom-3 h-36 opacity-[0.09] sm:h-48 [&>g]:fill-white [&>path]:fill-white" />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <CalendarTile
            className="hidden sm:inline-flex"
            band={format.dateTime(now, { month: "short", ...ist })}
            date={format.dateTime(now, { day: "numeric", ...ist })}
            foot={format.dateTime(now, { weekday: "short", ...ist })}
          />
          <div className="min-w-0">
            <h1
              id="doctor-hero-title"
              className="text-xl leading-tight font-bold tracking-tight text-white sm:text-2xl"
            >
              {first
                ? t(clinicSide ? `greetingClinic.${part}` : `greeting.${part}`, { name: first })
                : t(`greetingNoName.${part}`)}
            </h1>
            <p className="mt-1 text-sm text-blue-50">
              {dateLine}
              {extra.length > 0 && <span className="hidden sm:inline"> · {extra.join(" · ")}</span>}
            </p>
          </div>
        </div>
        <p className="hidden flex-wrap items-center gap-2 sm:flex sm:justify-end">
          {clinicSide && listing && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[13px] leading-5 font-semibold text-deep-blue">
              {listing.listed ? (
                <CircleCheck aria-hidden="true" className="size-3.5 text-green-ink" />
              ) : (
                <TriangleAlert aria-hidden="true" className="size-3.5 text-amber-800" />
              )}
              {listing.listed ? t("listed") : t("notListed")}
            </span>
          )}
          {/* A clinic is a registered partner (never "Verified"); a doctor shows HCQ's verification. */}
          {!clinicSide && verification?.state === "verified" ? (
            <VerifiedBadge />
          ) : (
            <RegisteredPartnerBadge
              label={tPortal("identity.registered")}
              hint={tPortal("identity.registeredHint")}
            />
          )}
          {reference && (
            <span className="inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-[13px] leading-5 font-semibold ring-1 ring-white/25">
              {reference}
            </span>
          )}
          {/* C2a: a clinic admin or front-desk member sees their role (owners do not). */}
          {clinicSide && (role === "clinic_admin" || role === "clinic_staff") && (
            <span className="inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-[13px] leading-5 font-semibold ring-1 ring-white/25">
              {tPortal(`teamRoles.${role}`)}
            </span>
          )}
        </p>
      </div>

      <div className="relative mt-3 flex flex-col gap-3 border-t border-white/20 pt-3 sm:mt-3 sm:flex-row sm:items-center sm:justify-between sm:pt-3">
        {next ? (
          <>
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-sm font-bold ring-1 ring-white/25 sm:size-10"
              >
                {initials(next.patientName)}
              </span>
              <p className="min-w-0">
                <span className="block truncate font-semibold">
                  {next.status === "checked_in" ? t("hereNow") : t("nextVisit")} ·{" "}
                  {next.patientName}
                </span>
                <span className="block truncate text-sm text-blue-50">
                  {[nextDay, time(format, next.startsAt), otherParty(side, next)].join(" · ")}
                  <span className="hidden sm:inline"> · {next.reference}</span>
                </span>
              </p>
            </div>
            <Link
              href={appointmentHref(ws, side, next.reference)}
              className={cn(
                "inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-deep-blue hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-deep-blue focus-visible:outline-none sm:w-auto",
              )}
            >
              {t("viewAppointment")}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </>
        ) : (
          <>
            <p className="text-sm text-blue-50">{up.ok ? t("noNext") : t("noNextUnknown")}</p>
            <Link
              href={appointmentListHref(ws, side)}
              className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-white/15 px-4 text-sm font-semibold ring-1 ring-white/30 hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:w-auto"
            >
              {t("seeConsultations")}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Stat cards

export async function DoctorStats({ ws, side = "doctor" }: SideProps) {
  const [up, past, t, format] = await Promise.all([
    loaders.upcoming(ws),
    loaders.past(ws),
    getTranslations("portal.doctorHome.stats"),
    getFormatter(),
  ]);
  if (!up.ok)
    return (
      <div className={cn(panel, "relative z-10 mt-3 sm:mx-4 sm:-mt-9")} data-layout-offset>
        <div className="pt-3 md:pt-4">
          <CardError ws={ws} />
        </div>
      </div>
    );
  const now = new Date();
  const today = istDay(now);
  const d = scheduleFor(up.data.rows, null, today, now);
  const live = d.rows;
  const count = (s: PartnerAppointment["status"]) => live.filter((a) => a.status === s).length;
  const lastWeek = sameDayLastWeek(past.ok ? past.data : null, today);
  const weekday = format.dateTime(dayDate(addDays(today, -7)), { weekday: "short", ...ist });
  const ahead = live.filter((a) => a.status === "confirmed" && new Date(a.startsAt) > now).length;
  const lastNoShow = [...live].reverse().find((a) => a.status === "no_show");
  const more = up.data.truncated ? "+" : "";
  const list = appointmentListHref(ws, side);
  const diff = lastWeek === null ? null : d.total - lastWeek;
  const cards = [
    {
      key: "total",
      value: d.total,
      Icon: CalendarCheck,
      chip: "bg-tint-blue text-brand-blue",
      foot:
        diff === null
          ? t("ahead", { count: ahead })
          : diff > 0
            ? t("more", { count: diff, day: weekday })
            : diff < 0
              ? t("fewer", { count: -diff, day: weekday })
              : t("same", { day: weekday }),
      footTone: diff !== null && diff > 0 ? "text-green-ink" : "text-body",
    },
    {
      key: "checkedIn",
      value: count("checked_in"),
      Icon: UserCheck,
      chip: "bg-teal-50 text-teal-800",
      foot: (() => {
        // One clinic for a doctor reads "At <clinic>"; a clinic always gets the waiting count.
        const places = [
          ...new Set(live.filter((a) => a.status === "checked_in").map((a) => a.clinicName)),
        ];
        return side === "doctor" && places.length === 1 && places[0]
          ? t("atClinic", { clinic: places[0] })
          : t("waiting", { count: count("checked_in") });
      })(),
      footTone: "text-body",
    },
    {
      key: "completed",
      value: count("completed"),
      Icon: CheckCircle2,
      chip: "bg-tint-green text-green-ink",
      foot:
        d.total > 0
          ? t("share", { percent: Math.round((count("completed") / d.total) * 100) })
          : t("noneYet"),
      footTone: "text-body",
    },
    {
      key: "noShow",
      value: count("no_show"),
      Icon: UserX,
      chip: "bg-warning-bg text-amber-800",
      foot: lastNoShow
        ? t("lastNoShow", {
            time: time(format, lastNoShow.startsAt),
            clinic: otherParty(side, lastNoShow),
          })
        : t("noneToday"),
      footTone: lastNoShow ? "text-amber-800" : "text-body",
    },
  ] as const;
  return (
    <ul
      data-layout-offset
      className="relative z-10 mt-3 grid grid-cols-2 gap-3 sm:mx-4 sm:-mt-9 lg:grid-cols-4"
    >
      {cards.map((c) => (
        <li key={c.key} className="min-w-0">
          <Link
            href={list}
            className={cn(
              panel,
              "flex h-full flex-col gap-0.5 p-3 shadow-sm hover:ring-brand-blue sm:min-h-28 sm:gap-1 sm:p-4",
              focusRing,
            )}
          >
            <span className="flex items-start justify-between gap-2">
              <span className="text-[13px] font-medium text-body sm:text-sm">
                {t(`labels.${c.key}`)}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-lg sm:size-8",
                  c.chip,
                )}
              >
                <c.Icon className="size-4" />
              </span>
            </span>
            <span className="text-2xl font-extrabold text-ink tabular-nums sm:text-3xl">
              {c.value}
              {c.key === "total" ? more : ""}
            </span>
            <span className={cn("text-xs leading-snug", c.footTone)}>{c.foot}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- Today's schedule

/** One visit on the calendar: its time, patient, clinic, fee and status, opening the visit. */
async function VisitCard({
  ws,
  side = "doctor",
  a,
  isNext,
}: SideProps & { a: PartnerAppointment; isNext: boolean }) {
  const format = await getFormatter();
  const s = STATUS[a.status];
  return (
    <Link
      href={appointmentHref(ws, side, a.reference)}
      className={cn(
        "group flex min-h-14 min-w-0 items-center gap-3 rounded-xl border border-l-4 border-line bg-panel px-3 py-2 hover:bg-page",
        s.edge,
        isNext && "bg-tint-blue-soft ring-1 ring-brand-blue/40",
        focusRing,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "hidden size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold min-[400px]:flex",
          s.dot,
        )}
      >
        {initials(a.patientName)}
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span
          className={cn(
            "truncate font-semibold",
            a.status === "cancelled" ? "text-body" : "text-ink",
          )}
        >
          {a.patientName}
        </span>
        <span className="truncate text-xs text-body">
          <span className={cn("font-semibold", isNext ? "text-brand-blue" : "text-ink")}>
            {time(format, a.startsAt)}
          </span>
          {` · ${otherParty(side, a)} · ${a.reference}`}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
        <span
          className={cn(
            "text-sm font-semibold tabular-nums",
            a.status === "cancelled" ? "text-body line-through" : "text-ink",
          )}
        >
          {rupees(format, side === "clinic" ? a.toPayPaise : a.feePaise)}
        </span>
        <StatusPill status={a.status} />
      </span>
      <ChevronRight aria-hidden="true" className="hidden size-4 shrink-0 text-body sm:block" />
    </Link>
  );
}

/** The phone version of a visit (owner mockup): time and clinic over the patient, status top right. */
async function AgendaCard({
  ws,
  side = "doctor",
  a,
  isNext,
}: SideProps & { a: PartnerAppointment; isNext: boolean }) {
  const format = await getFormatter();
  const s = STATUS[a.status];
  return (
    <Link
      href={appointmentHref(ws, side, a.reference)}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] gap-2 rounded-xl border border-l-4 border-line bg-panel px-3.5 py-3 hover:bg-page",
        s.edge,
        isNext && "bg-tint-blue-soft ring-1 ring-brand-blue/40",
        focusRing,
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "min-w-0 truncate text-sm",
            isNext ? "font-semibold text-brand-blue" : "text-body",
          )}
        >
          {time(format, a.startsAt)} · {otherParty(side, a)}
        </span>
        <StatusPill status={a.status} />
      </span>
      <span className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold",
            s.dot,
          )}
        >
          {initials(a.patientName)}
        </span>
        <span className="grid min-w-0 flex-1">
          <span
            className={cn(
              "truncate text-base font-semibold",
              a.status === "cancelled" ? "text-body" : "text-ink",
            )}
          >
            {a.patientName}
          </span>
          <span className="truncate text-sm text-body">{a.reference}</span>
        </span>
        <span
          className={cn(
            "shrink-0 text-base font-semibold tabular-nums",
            a.status === "cancelled" ? "text-body line-through" : "text-ink",
          )}
        >
          {rupees(format, side === "clinic" ? a.toPayPaise : a.feePaise)}
        </span>
      </span>
    </Link>
  );
}

/** Phones: the day as a short agenda instead of hour rows (owner mockup). */
async function DayAgenda({ ws, side = "doctor", day }: SideProps & { day: ScheduleDay }) {
  const [t, format] = await Promise.all([
    getTranslations("portal.doctorHome.schedule"),
    getFormatter(),
  ]);
  const now = new Date();
  const { here, ahead, done, today } = agendaOrder(day, now);
  const nextId = nextVisit(day.rows, now)?.id;
  if (day.rows.length === 0) return null;
  const card = (a: PartnerAppointment) => (
    <li key={a.id}>
      <AgendaCard ws={ws} side={side} a={a} isNext={a.id === nextId} />
    </li>
  );
  return (
    <ol className="grid grid-cols-[minmax(0,1fr)] gap-3 px-4 pb-3 md:pb-4">
      {here.map(card)}
      {today && (
        <li className="flex items-center gap-2" data-now="">
          <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-sm font-bold whitespace-nowrap text-teal-800 ring-1 ring-teal/40">
            {t("nowAt", {
              time: format.dateTime(now, { hour: "numeric", minute: "2-digit", ...ist }),
            })}
          </span>
          <span aria-hidden="true" className="h-0.5 flex-1 rounded-full bg-teal" />
        </li>
      )}
      {ahead.map(card)}
      {done.map(card)}
    </ol>
  );
}

/**
 * A day as calendar hours (8 AM to 8 PM, stretched for visits outside), empty hours included. On today the hours
 * already gone fold into one "Earlier today" row with its counts; it opens to show those visits.
 */
async function DayCalendar({
  ws,
  side = "doctor",
  day,
  label,
}: SideProps & { day: ScheduleDay; label: string }) {
  const [t, format] = await Promise.all([
    getTranslations("portal.doctorHome.schedule"),
    getFormatter(),
  ]);
  const now = new Date();
  const g = hourGrid(day, now);
  const nextId = nextVisit(day.rows, now)?.id;
  const hourLabel = (h: number) =>
    format.dateTime(new Date(`${day.day}T${String(h).padStart(2, "0")}:00:00+05:30`), {
      hour: "numeric",
      ...ist,
    });
  const nowText = format.dateTime(now, { hour: "numeric", minute: "2-digit", ...ist });
  const nowLine = (
    <div key="now" className="flex items-center gap-2" data-now="">
      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-bold whitespace-nowrap text-teal-800 ring-1 ring-teal/40">
        {t("nowAt", { time: nowText })}
      </span>
      <span aria-hidden="true" className="h-0.5 flex-1 rounded-full bg-teal" />
    </div>
  );
  const earlier = g.earlier;
  const count = (st: PartnerAppointment["status"]) =>
    (earlier ?? []).filter((a) => a.status === st).length;
  const parts = [
    count("completed") > 0 ? t("partCompleted", { count: count("completed") }) : null,
    count("no_show") > 0 ? t("partNoShow", { count: count("no_show") }) : null,
    count("cancelled") > 0 ? t("partCancelled", { count: count("cancelled") }) : null,
    count("checked_in") + count("confirmed") > 0
      ? t("partOpen", { count: count("checked_in") + count("confirmed") })
      : null,
  ].filter(Boolean);
  return (
    <div
      tabIndex={0}
      aria-label={label}
      className="h-[62dvh] min-h-80 overflow-y-auto overscroll-contain px-4 pb-2 focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset sm:px-5 lg:h-auto lg:min-h-[max(28rem,calc(100dvh-15rem))] lg:flex-1 lg:basis-0"
    >
      {earlier !== null && g.nowHour !== null && g.nowHour >= 0 && (
        <div className="mb-2">
          {earlier.length === 0 ? (
            <p className="flex min-h-11 items-center gap-2 rounded-lg bg-page px-3 text-sm text-body">
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 opacity-0" />
              {t("earlierNone", { until: hourLabel(g.nowHour) })}
            </p>
          ) : (
            <details className="group rounded-lg bg-page ring-1 ring-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-sm focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-body transition-transform group-open:rotate-90 motion-reduce:transition-none"
                />
                <span className="font-semibold text-ink">
                  {t("earlier", { count: earlier.length, until: hourLabel(g.nowHour) })}
                </span>
                {parts.length > 0 && <span className="text-body">· {parts.join(" · ")}</span>}
              </summary>
              <ol className="grid gap-2 px-2 pb-2">
                {earlier.map((a) => (
                  <li key={a.id}>
                    <VisitCard ws={ws} side={side} a={a} isNext={false} />
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      )}
      {g.nowHour === -1 && <div className="pb-2">{nowLine}</div>}
      <ol>
        {g.hours.map(({ hour, rows }) => {
          const nowHere = g.nowHour === hour;
          const cut = nowHere ? rows.findIndex((a) => new Date(a.startsAt) > now) : -1;
          const at = cut === -1 ? rows.length : cut;
          return (
            <li
              key={hour}
              className="grid min-h-14 grid-cols-[3.25rem_minmax(0,1fr)] border-t border-line sm:grid-cols-[4rem_minmax(0,1fr)]"
            >
              <span
                className={cn(
                  "pt-1.5 pr-2 text-xs tabular-nums",
                  nowHere ? "font-bold text-teal-800" : "text-body",
                )}
              >
                {hourLabel(hour)}
              </span>
              <div className="grid content-start gap-1.5 py-1.5">
                {rows.slice(0, at).map((a) => (
                  <VisitCard key={a.id} ws={ws} side={side} a={a} isNext={a.id === nextId} />
                ))}
                {nowHere && nowLine}
                {rows.slice(at).map((a) => (
                  <VisitCard key={a.id} ws={ws} side={side} a={a} isNext={a.id === nextId} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export async function DoctorSchedule({ ws, side = "doctor" }: SideProps) {
  const [up, cancelled, t] = await Promise.all([
    loaders.upcoming(ws),
    loaders.cancelled(ws),
    getTranslations("portal.doctorHome.schedule"),
  ]);
  const now = new Date();
  const today = istDay(now);
  const title = (
    <h2 id="schedule-title" className="text-base font-semibold text-ink">
      {t("title")}
    </h2>
  );
  const footer = (
    <div className="flex justify-end border-t border-line px-4 py-1 sm:px-5">
      <Link
        href={appointmentListHref(ws, side)}
        className="inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
      >
        {t("seeAll")}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </div>
  );
  if (!up.ok)
    return (
      <section aria-labelledby="schedule-title" className={cn(panel, "lg:col-span-2")}>
        <div className={cardHead}>{title}</div>
        <CardError ws={ws} />
      </section>
    );
  const off = cancelled.ok ? cancelled.data.rows : null;
  const d0 = scheduleFor(up.data.rows, off, today, now);
  const d1 = scheduleFor(up.data.rows, off, addDays(today, 1), now);
  const pct = d0.total === 0 ? 0 : d0.completed / d0.total;
  return (
    <section
      aria-labelledby="schedule-title"
      className={cn(panel, "lg:flex lg:flex-1 lg:flex-col")}
    >
      <ScheduleTabs
        label={t("tabsLabel")}
        tabs={[t("today"), t("tomorrow")]}
        header={
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {title}
            {d0.total > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-page px-2.5 py-1 text-xs font-semibold text-ink ring-1 ring-line">
                <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 -rotate-90">
                  <circle
                    cx="10"
                    cy="10"
                    r="8"
                    fill="none"
                    strokeWidth="3"
                    className="stroke-line"
                  />
                  <circle
                    cx="10"
                    cy="10"
                    r="8"
                    fill="none"
                    strokeWidth="3"
                    strokeLinecap="round"
                    className="stroke-green-accent"
                    strokeDasharray={`${(pct * 50.27).toFixed(2)} 50.27`}
                  />
                </svg>
                {t("progress", { done: d0.completed, total: d0.total })}
              </span>
            )}
          </div>
        }
        panels={[
          <div key="today" className="pt-3 lg:flex lg:flex-1 lg:flex-col">
            {d0.rows.length === 0 && (
              <p className="px-4 pb-3 text-sm text-body sm:px-5">{t("emptyToday")}</p>
            )}
            <div className="sm:hidden">
              <DayAgenda ws={ws} side={side} day={d0} />
            </div>
            <div className="hidden sm:block lg:flex lg:flex-1 lg:flex-col">
              <DayCalendar ws={ws} side={side} day={d0} label={t("today")} />
            </div>
            {footer}
          </div>,
          <div key="tomorrow" className="pt-3 lg:flex lg:flex-1 lg:flex-col">
            {d1.rows.length === 0 && (
              <p className="px-4 pb-3 text-sm text-body sm:px-5">{t("emptyTomorrow")}</p>
            )}
            <div className="sm:hidden">
              <DayAgenda ws={ws} side={side} day={d1} />
            </div>
            <div className="hidden sm:block lg:flex lg:flex-1 lg:flex-col">
              <DayCalendar ws={ws} side={side} day={d1} label={t("tomorrow")} />
            </div>
            {footer}
          </div>,
        ]}
      />
    </section>
  );
}

// ---------------------------------------------------------------- Needs attention

export async function DoctorAttention({ ws, side = "doctor" }: SideProps) {
  const tHome = await getTranslations("portal.doctorHome.attention");
  type Row = { key: string; text: string; fix: string; segment: string };
  let rows: Row[];
  let complete: boolean;
  let allSet: string;
  let moreText: (count: number) => string;
  if (side === "clinic") {
    // The clinic's own list (D1 `needsYou`), shown in the same card as the doctor's.
    const [profile, visits, doctors, transfer, unmarked, setupOpen, t, format] = await Promise.all([
      loaders.profile(ws),
      loaders.visits(ws),
      loaders.doctors(ws),
      loaders.transfer(ws),
      loaders.offersUnmarked(ws),
      clinicSetupItems(ws),
      getTranslations("portal.clinicDashboard.needs"),
      getFormatter(),
    ]);
    const r = needsYou({ profile, visits, doctors, transfer, unmarked });
    const text = (n: Need) =>
      n.kind === "doctorNotBookable"
        ? t("doctorNotBookable", {
            name: n.name ?? "",
            reason: t(`reasons.${n.reason ?? "other"}`),
          })
        : n.kind === "offersUnmarked"
          ? t("offersUnmarked", {
              count: n.count ?? 0,
              amount: rupees(format, unmarked?.offersPaise ?? 0),
              date: format.dateTime(new Date(unmarked?.firstDeadline ?? 0), {
                day: "numeric",
                month: "short",
                hour: "numeric",
                minute: "2-digit",
                ...ist,
              }),
            })
          : visits.ok && visits.data.truncated && n.kind === "visitsAttention"
            ? t("visitsAttentionMore", { count: n.count ?? 0 })
            : t(n.kind, { count: n.count ?? 0 });
    rows = r.items.map((n, i) => ({
      key: `${n.kind}-${i}`,
      text: text(n),
      fix: t(`fix.${n.kind}`),
      segment: n.segment,
    }));
    // "All set" only when setup is finished too, so it never sits above open setup items.
    complete = r.complete && setupOpen.length === 0;
    allSet = t("allSet");
    moreText = (count) => t("more", { count });
  } else {
    const [profile, visits, clinics, t] = await Promise.all([
      loaders.doctorProfile(ws),
      loaders.visits(ws),
      loaders.clinics(ws),
      getTranslations("portal.doctorDashboard.needs"),
    ]);
    const r = doctorNeeds({ profile, visits, clinics });
    const text = (n: DoctorNeed) =>
      n.kind === "clinicNotBookable"
        ? t("clinicNotBookable", {
            name: n.name ?? "",
            reason: t(`reasons.${n.reason ?? "other"}`),
          })
        : n.kind === "timingsProposed"
          ? t("timingsProposed", { name: n.name ?? "" })
          : n.kind === "verification"
            ? t(`verification.${n.state ?? "expired"}`)
            : visits.ok && visits.data.truncated && n.kind === "visitsAttention"
              ? t("visitsAttentionMore", { count: n.count ?? 0 })
              : t(n.kind, { count: n.count ?? 0 });
    rows = r.items.map((n, i) => ({
      key: `${n.kind}-${i}`,
      text: text(n),
      fix: t(`fix.${n.kind}`),
      segment: n.segment,
    }));
    complete = r.complete;
    allSet = t("allSet");
    moreText = (count) => t("more", { count });
  }
  if (rows.length === 0)
    return complete ? (
      <p className="flex items-center gap-2 rounded-2xl border border-green-accent/40 bg-tint-green px-4 py-3 text-sm font-semibold text-green-ink sm:px-5">
        <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
        {allSet}
      </p>
    ) : null;
  const shown = rows.slice(0, 3);
  return (
    <section aria-labelledby="attention-title" className={cn(panel, "p-4 sm:p-5")}>
      <div className="flex gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800"
        >
          <TriangleAlert className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="attention-title" className="flex items-center gap-2 text-base font-bold text-ink">
            {tHome("title")}
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
              {rows.length}
            </span>
          </h2>
          <ul className="mt-1 divide-y divide-line">
            {shown.map((n) => (
              <li key={n.key} className="grid gap-2 py-2.5 last:pb-0">
                <p className="text-[15px] leading-snug text-body">{n.text}</p>
                <Link
                  href={workspaceHref(ws, n.segment)}
                  aria-label={`${n.fix}: ${n.text}`}
                  className={cn(
                    "inline-flex min-h-11 w-fit items-center rounded-lg bg-amber-100 px-4 text-sm font-semibold text-amber-800 hover:bg-amber-200",
                    focusRing,
                  )}
                >
                  {n.fix}
                </Link>
              </li>
            ))}
          </ul>
          {rows.length > shown.length && (
            <p className="text-sm text-body">{moreText(rows.length - shown.length)}</p>
          )}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Next 7 days (desk-calendar pages)

export async function DoctorWeek({ ws, side = "doctor" }: SideProps) {
  const [v, t, format] = await Promise.all([
    loaders.visits(ws),
    getTranslations("portal.doctorHome.week"),
    getFormatter(),
  ]);
  const title = (
    <h2 id="week-title" className="text-base font-semibold text-ink">
      {t("title")}
    </h2>
  );
  if (!v.ok)
    return (
      <section aria-labelledby="week-title" className={panel}>
        <div className={cardHead}>{title}</div>
        <CardError ws={ws} />
      </section>
    );
  const s = v.data;
  const max = Math.max(1, ...s.week.map((d) => d.count));
  return (
    <section aria-labelledby="week-title" className={panel}>
      <div className={cardHead}>
        {title}
        <span className="text-sm text-body">
          {t("total", { count: s.weekTotal, more: s.truncated ? "+" : "" })}
        </span>
      </div>
      {/* Bars sit in a fixed-height row, so their percentage heights always resolve. */}
      <ol className="mx-4 mt-2 mb-4 grid grid-cols-7 gap-1.5 border-t border-line pt-3 sm:mx-5">
        {s.week.map((d, i) => {
          const date = dayDate(d.day);
          const today = i === 0;
          return (
            <li key={d.day} className="min-w-0">
              <Link
                href={appointmentListHref(ws, side, "upcoming", today ? null : d.day)}
                aria-label={t("dayLabel", {
                  day: format.dateTime(date, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    ...ist,
                  }),
                  count: d.count,
                })}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-lg py-1 hover:bg-page",
                  focusRing,
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "text-xs font-bold tabular-nums",
                    today ? "text-brand-blue" : "text-body",
                  )}
                >
                  {d.count}
                </span>
                <span aria-hidden="true" className="flex h-24 w-full items-end justify-center">
                  <span
                    className={cn(
                      "block w-full max-w-10 rounded-t-lg",
                      d.count === 0 ? "bg-line" : today ? "bg-brand-blue" : "bg-blue-100",
                    )}
                    style={{
                      height: d.count === 0 ? "4px" : `${Math.max(8, (d.count / max) * 100)}%`,
                    }}
                  />
                </span>
                <span
                  aria-hidden="true"
                  className={cn("text-xs", today ? "font-bold text-brand-blue" : "text-body")}
                >
                  {format.dateTime(date, { weekday: "short", ...ist })}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------- Your clinics

export async function DoctorClinics({ ws, side = "doctor" }: SideProps) {
  // A doctor sees their clinics; a clinic sees its doctors (same summary shape, D1 `summariseDoctors`).
  const clinicSide = side === "clinic";
  const [c, up, t, tReasons, format] = await Promise.all([
    clinicSide ? loaders.doctors(ws) : loaders.clinics(ws),
    loaders.upcoming(ws),
    getTranslations(clinicSide ? "portal.doctorHome.doctors" : "portal.doctorHome.clinics"),
    getTranslations(
      clinicSide
        ? "portal.clinicDashboard.needs.reasons"
        : "portal.doctorDashboard.clinics.reasons",
    ),
    getFormatter(),
  ]);
  const manageSeg = clinicSide ? "clinic/doctors" : "doctor/clinics";
  const fixSeg = clinicSide ? "clinic/schedule" : "doctor/availability";
  const head = (
    <div className={cardHead}>
      <h2 id="clinics-title" className="text-base font-semibold text-ink">
        {t("title")}
      </h2>
      <Link
        href={workspaceHref(ws, manageSeg)}
        className="inline-flex min-h-11 items-center rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
      >
        {t("manage")}
      </Link>
    </div>
  );
  if (!c.ok)
    return (
      <section aria-labelledby="clinics-title" className={panel}>
        {head}
        <CardError ws={ws} />
      </section>
    );
  const counts = up.ok
    ? countByReference(up.data.rows, clinicSide ? "doctorReference" : "clinicReference")
    : null;
  const rows = c.data.rows;
  return (
    <section aria-labelledby="clinics-title" className={cn(panel, "pb-2")}>
      {head}
      {(c.data.waitingForYou > 0 || c.data.waitingForHcq > 0) && (
        <p className="mx-4 mb-1 text-xs text-body sm:mx-5">
          {[
            c.data.waitingForYou > 0 ? t("waitingForYou", { count: c.data.waitingForYou }) : null,
            c.data.waitingForHcq > 0 ? t("waitingForHcq", { count: c.data.waitingForHcq }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="px-4 pt-1 pb-3 text-sm text-body sm:px-5">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.slice(0, 5).map((r, i) => (
            <li key={r.linkId}>
              <Link
                href={workspaceHref(ws, r.reason && r.reason !== "other" ? fixSeg : manageSeg)}
                className={cn(
                  // Narrow right column (1024 to 1279px): the status goes under the name.
                  "flex min-h-14 items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-page sm:px-5 lg:max-xl:flex-wrap",
                  focusRing,
                  "focus-visible:ring-offset-0 focus-visible:ring-inset",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold",
                    i % 2 === 0 ? "bg-tint-blue text-deep-blue" : "bg-teal-50 text-teal-800",
                  )}
                >
                  {initials(r.name)}
                </span>
                <span className="grid min-w-0 flex-1 lg:max-xl:basis-[calc(100%-3.25rem)]">
                  <span className="truncate font-semibold text-ink">{r.name}</span>
                  <span className="text-xs leading-snug text-body">
                    {[
                      clinicSide ? r.speciality : null,
                      r.feePaise !== null
                        ? t("perVisit", { fee: rupees(format, r.feePaise) })
                        : null,
                      counts && r.reference
                        ? t("weekVisits", { count: counts.get(r.reference) ?? 0 })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {r.reason === null ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-tint-green px-2 py-0.5 text-xs font-semibold text-green-ink lg:max-xl:ml-13">
                    <CheckCircle2 aria-hidden="true" className="size-3.5" />
                    {t("ready")}
                  </span>
                ) : (
                  <span
                    className={cn(
                      "inline-flex max-w-[45%] shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-right text-xs font-semibold lg:max-xl:ml-13 lg:max-xl:max-w-none",
                      r.reason === "startsLater"
                        ? "bg-page text-body"
                        : "bg-warning-bg text-amber-800",
                    )}
                  >
                    {r.reason !== "startsLater" && (
                      <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
                    )}
                    {tReasons(r.reason)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 5 && (
        <p className="px-4 pt-1 text-sm text-body sm:px-5">
          {t("more", { count: rows.length - 5 })}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Visit fees this week

export async function DoctorFees({ ws, side = "doctor" }: SideProps) {
  const clinicSide = side === "clinic";
  const [up, past, st, t, tMoney, format] = await Promise.all([
    loaders.upcoming(ws),
    loaders.past(ws),
    clinicSide ? loaders.statements(ws) : Promise.resolve(null),
    getTranslations("portal.doctorHome.fees"),
    getTranslations("portal.clinicDashboard.money"),
    getFormatter(),
  ]);
  // A clinic's note is its latest weekly statement when there is one (D1 money card facts).
  const latest =
    st?.ok === true
      ? [...st.data].sort((a, b) => b.weekStart.localeCompare(a.weekStart))[0]
      : undefined;
  const note = !clinicSide
    ? t("note")
    : latest
      ? `${tMoney("week", {
          date: format.dateTime(dayDate(latest.weekStart), {
            day: "numeric",
            month: "short",
            ...ist,
          }),
        })} · ${tMoney(`status.${latest.status}`)}`
      : t("noteClinic");
  const title = (
    <h2 id="fees-title" className="text-base font-semibold text-ink">
      {t("title")}
    </h2>
  );
  if (!up.ok || !past.ok)
    return (
      <section aria-labelledby="fees-title" className={panel}>
        <div className={cardHead}>{title}</div>
        <CardError ws={ws} />
      </section>
    );
  const f = feesThisWeek(
    past.data,
    up.data.rows,
    new Date(),
    clinicSide ? "toPayPaise" : "feePaise",
  );
  const change = percentChange(f.totalPaise, f.lastWeekPaise);
  const days = f.daily.map((v, i) => ({
    v,
    label: format.dateTime(dayDate(addDays(f.weekStart, i)), { weekday: "short", ...ist }),
  }));
  const known = days.filter((d): d is { v: number; label: string } => d.v !== null);
  const top = Math.max(1, ...known.map((d) => d.v));
  const W = 160;
  const H = 48;
  const pts = known.map((d, i) => [
    known.length === 1 ? W / 2 : 4 + (i * (W - 8)) / 6,
    H - 6 - (d.v / top) * (H - 12),
  ]);
  return (
    <section aria-labelledby="fees-title" className={cn(panel, "flex h-full flex-col")}>
      <div className={cardHead}>
        {title}
        {change !== null && (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
              change >= 0 ? "bg-tint-green text-green-ink" : "bg-warning-bg text-amber-800",
            )}
          >
            {change >= 0 ? (
              <TrendingUp aria-hidden="true" className="size-3.5" />
            ) : (
              <TrendingDown aria-hidden="true" className="size-3.5" />
            )}
            {change > 0
              ? t("up", { percent: change })
              : change < 0
                ? t("down", { percent: -change })
                : t("same")}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-wrap content-start items-end justify-between gap-4 px-4 pt-3 pb-3 sm:px-5 md:pb-4">
        <div className="min-w-0">
          <p className="text-3xl font-extrabold text-ink tabular-nums sm:text-4xl">
            {rupees(format, f.totalPaise)}
          </p>
          <p className="mt-1 text-xs text-body">
            {t(clinicSide ? "collected" : "earned", { count: f.visits })}
          </p>
        </div>
        {f.visits > 0 && (
          <figure className="m-0">
            <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} className="h-12 w-40">
              <polyline
                points={pts.map((p) => p.join(",")).join(" ")}
                fill="none"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                className="stroke-green-accent"
              />
              {pts.length > 0 && (
                <circle
                  cx={pts.at(-1)?.[0]}
                  cy={pts.at(-1)?.[1]}
                  r="3.5"
                  className="fill-green-accent"
                />
              )}
            </svg>
            <figcaption className="sr-only">
              {t("chart", {
                list: known.map((d) => `${d.label} ${rupees(format, d.v)}`).join(", "),
              })}
            </figcaption>
          </figure>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-1 sm:px-5">
        <p className="text-xs text-body">{note}</p>
        <Link
          href={workspaceHref(ws, "earnings")}
          className="inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          {t("seeAll")}
        </Link>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Updates

const NOTICE_LOOK: Record<string, { Icon: typeof Bell; tone: string }> = {
  appointment_booked: { Icon: CalendarPlus, tone: "bg-tint-blue text-brand-blue" },
  appointment_moved: { Icon: CalendarClock, tone: "bg-tint-blue text-deep-blue" },
  appointment_cancelled: { Icon: CalendarX, tone: "bg-red-50 text-red-800" },
  appointment_attention: { Icon: TriangleAlert, tone: "bg-warning-bg text-amber-800" },
};

export async function DoctorUpdates({ ws, side = "doctor" }: SideProps) {
  const clinicSide = side === "clinic";
  const [n, up, profile, t, tk, format] = await Promise.all([
    loaders.notices(ws),
    loaders.upcoming(ws),
    // HCQ's decisions on this side's change requests (doctor credentials or clinic details).
    clinicSide ? loaders.profile(ws) : loaders.doctorProfile(ws),
    getTranslations("portal.doctorHome.updates"),
    getTranslations("portal.notices.kinds"),
    getFormatter(),
  ]);
  const title = (count: number) => (
    <h2 id="updates-title" className="flex items-center gap-2 text-base font-semibold text-ink">
      {t("title")}
      {count > 0 && (
        <span className="rounded-full bg-tint-blue px-2 py-0.5 text-xs font-bold text-deep-blue">
          {t("unread", { count })}
        </span>
      )}
    </h2>
  );
  // Stretches to the schedule's bottom on wide screens; its list scrolls inside.
  const shell = "flex flex-col lg:absolute lg:inset-0";
  if (!n.ok && !profile.ok)
    return (
      <section aria-labelledby="updates-title" className={cn(panel, shell)}>
        <div className={cardHead}>{title(0)}</div>
        <CardError ws={ws} />
      </section>
    );
  const notices = n.ok ? n.data : [];
  const unread = notices.filter((x) => x.unread);
  const items = doctorUpdates(notices, profile.ok ? profile.data.changes : [], 12);
  const byRef = new Map((up.ok ? up.data.rows : []).map((a) => [a.reference, a]));
  const now = new Date();
  const line = (x: WorkspaceNotice) => {
    const a = x.reference ? byRef.get(x.reference) : undefined;
    if (a)
      return `${a.patientName} · ${format.dateTime(new Date(a.startsAt), { weekday: "short", hour: "numeric", minute: "2-digit", ...ist })} · ${otherParty(side, a)}`;
    return x.reference ?? "";
  };
  const row = (x: DoctorUpdate) => {
    if (x.source === "hcq") {
      const c = x.change;
      const kindKey = `hcqKinds.${c.kind}`;
      const what = t.has(kindKey as never) ? t(kindKey as never) : t("hcqKinds.other");
      const head =
        c.status === "approved"
          ? t("hcqApproved", { what })
          : c.status === "rejected"
            ? t("hcqRejected", { what })
            : t("hcqPending", { what });
      return {
        href: workspaceHref(ws, clinicSide ? "clinic/profile" : "doctor/profile"),
        Icon: c.status === "rejected" ? CircleX : c.status === "approved" ? CircleCheck : Clock,
        tone:
          c.status === "rejected"
            ? "bg-red-50 text-red-800"
            : c.status === "approved"
              ? "bg-tint-green text-green-ink"
              : "bg-warning-bg text-amber-800",
        source: t("fromHcq"),
        head,
        sub:
          c.status === "rejected" && c.decisionReason
            ? t("hcqReason", { reason: c.decisionReason })
            : t("hcqOpen"),
        unread: false,
      };
    }
    const ref = x.notice.kind.startsWith("appointment_")
      ? normaliseReference(x.notice.reference)
      : null;
    const look = NOTICE_LOOK[x.notice.kind] ?? { Icon: Bell, tone: "bg-page text-body" };
    return {
      href: ref ? appointmentHref(ws, side, ref) : workspaceHref(ws, "notifications"),
      Icon: look.Icon,
      tone: look.tone,
      source: t("fromPatient"),
      head: tk(x.notice.kind),
      sub: line(x.notice),
      unread: x.unread,
    };
  };
  return (
    <section aria-labelledby="updates-title" className={cn(panel, shell)}>
      <div className={cardHead}>
        {title(unread.length)}
        {unread.length > 0 && (
          <MarkAllRead
            workspaceId={ws}
            ids={unread.map((x) => x.id)}
            label={t("markAll")}
            failed={t("failed")}
          />
        )}
      </div>
      {!n.ok && <CardError ws={ws} />}
      {items.length === 0 ? (
        <p className="px-4 pt-1 pb-3 text-sm text-body sm:px-5">{t("empty")}</p>
      ) : (
        <ul className="mt-1 min-h-0 flex-1 divide-y divide-line overflow-y-auto overscroll-contain">
          {items.map((x) => {
            const r = row(x);
            return (
              <li key={x.id}>
                <Link
                  href={r.href}
                  className="flex min-h-14 items-start gap-3 px-4 py-3 hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg",
                      r.tone,
                    )}
                  >
                    <r.Icon className="size-4" />
                  </span>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold tracking-wide text-body uppercase">
                        {r.source}
                      </span>
                      <span className="shrink-0 text-xs text-body">
                        {format.relativeTime(new Date(x.at), now)}
                      </span>
                    </span>
                    <span className={cn("text-sm text-ink", r.unread && "font-semibold")}>
                      {r.head}
                      {r.unread && (
                        <span className="ml-2 inline-block size-2 rounded-full bg-brand-blue align-middle">
                          <span className="sr-only">{t("unreadDot")}</span>
                        </span>
                      )}
                    </span>
                    <span className="text-sm break-words text-body">{r.sub}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex justify-end border-t border-line px-4 py-1 sm:px-5">
        <Link
          href={workspaceHref(ws, "notifications")}
          className="inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          {t("seeAll")}
        </Link>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Setup strip

export async function DoctorSetupStrip({ ws, side = "doctor" }: SideProps) {
  if (side === "clinic") return <ClinicSetupStrip ws={ws} />;
  const [profile, timings, listing, t, tDir, format] = await Promise.all([
    loaders.doctorProfile(ws),
    loaders.doctorTimings(ws),
    loaders.listing(ws),
    getTranslations("portal.doctorHome.setup"),
    getTranslations("portal.directoryStatus"),
    getFormatter(),
  ]);
  if (!profile.ok) return null;
  const p = profile.data;
  const day = (iso: string) =>
    format.dateTime(dayDate(iso.slice(0, 10)), {
      day: "numeric",
      month: "short",
      year: "numeric",
      ...ist,
    });
  const todo: SetupItem[] = [];
  const v = p.verification;
  if (v.state !== "verified")
    todo.push({ key: "verification", text: t(`verification.${v.state}`), seg: "doctor/profile" });
  if (!p.agreementUploadedOn)
    todo.push({ key: "agreement", text: t("agreementMissing"), seg: "doctor/profile" });
  const pending = p.changes.filter((c) => c.status === "pending").length;
  if (pending > 0)
    todo.push({
      key: "changes",
      text: t("changesWithHcq", { count: pending }),
      seg: "doctor/profile",
    });
  if (listing && !listing.listed)
    todo.push({
      key: "directory",
      text: t("directoryHidden"),
      seg: "doctor/profile",
      notes: [...new Set(listing.reasons.map(reasonKey))].map((r) => tDir(`reasons.${r}`)),
    });
  if (timings.ok) {
    const m = timings.data.consultMode;
    if ((m === "online" || m === "both") && !timings.data.online.current)
      todo.push({ key: "online", text: t("onlineNoTimings"), seg: "doctor/availability" });
    const today = istDay(new Date());
    const leave = [...timings.data.leave]
      .filter((l) => l.endsOn >= today)
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
    if (leave)
      todo.push({
        key: "leave",
        text:
          leave.startsOn === leave.endsOn
            ? t("leaveOn", { date: day(leave.startsOn) })
            : t("leaveFrom", { from: day(leave.startsOn), to: day(leave.endsOn) }),
        seg: "doctor/availability",
      });
  }
  const done = todo.filter((x) => x.key !== "leave").length === 0;
  // Complete setup needs no card (owner, 2026-12-27); an upcoming leave still shows on its own.
  if (done && todo.length === 0) return null;
  return (
    <SetupStripView
      ws={ws}
      todo={todo}
      done={done}
      title={done ? t("upcoming") : t("title")}
      note={
        v.state === "verified"
          ? v.validUntil
            ? t("verifiedUntil", { date: day(v.validUntil) })
            : t("verified")
          : null
      }
      linkSeg="doctor/profile"
      linkLabel={t("viewProfile")}
    />
  );
}

type SetupItem = { key: string; text: string; seg: string; notes?: string[] };

/** The setup card's look, shared by both sides: a title line with its link, then the open items. */
function SetupStripView({
  ws,
  todo,
  done,
  title,
  note,
  linkSeg,
  linkLabel,
}: Props & {
  todo: SetupItem[];
  done: boolean;
  title: string;
  note: string | null;
  linkSeg: string;
  linkLabel: string;
}) {
  return (
    <section aria-labelledby="setup-title" className={cn(panel, "h-full")}>
      <div className={cardHead}>
        <h2 id="setup-title" className="flex flex-wrap items-center gap-x-2 text-base">
          {done ? (
            <CalendarClock aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
          ) : (
            <ClipboardList aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
          )}
          <span className="font-semibold text-ink">{title}</span>
          {note && <span className="text-sm text-body">· {note}</span>}
        </h2>
        <Link
          href={workspaceHref(ws, linkSeg)}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          {linkLabel}
        </Link>
      </div>
      {todo.length > 0 && (
        <ul className="grid gap-x-4 gap-y-1 px-4 pb-3 sm:grid-cols-2 sm:px-5 sm:pb-4 lg:grid-cols-1">
          {todo.map((x) => (
            <li key={x.key}>
              <Link
                href={workspaceHref(ws, x.seg)}
                className="flex min-h-11 items-start gap-2 rounded-md py-2 text-sm hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
              >
                {x.key === "leave" ? (
                  <CalendarClock
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-brand-blue"
                  />
                ) : (
                  <TriangleAlert
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-warning"
                  />
                )}
                <span className="min-w-0">
                  <span className="font-medium text-ink">{x.text}</span>
                  {x.notes && x.notes.length > 0 && (
                    <span className="block text-xs text-body">{x.notes.join(" ")}</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * UI-R2: a clinic's open setup items (from the D1 setup card's facts): HCQ review, changes with HCQ, the licence,
 * opening hours, a one-person team, and the patient directory with its reasons. Gone once nothing is open.
 */
async function ClinicSetupStrip({ ws }: Props) {
  const [todo, t] = await Promise.all([
    clinicSetupItems(ws),
    getTranslations("portal.doctorHome.setup"),
  ]);
  if (todo.length === 0) return null;
  return (
    <SetupStripView
      ws={ws}
      todo={todo}
      done={false}
      title={t("title")}
      note={null}
      linkSeg="clinic/profile"
      linkLabel={t("viewClinicProfile")}
    />
  );
}

/** The clinic's open setup items; the reads are per-request cached, so Needs attention can ask too. */
async function clinicSetupItems(ws: string): Promise<SetupItem[]> {
  const [profile, hours, team, listing, t, tSetup, tDir, format] = await Promise.all([
    loaders.profile(ws),
    loaders.hours(ws),
    loaders.team(ws),
    loaders.listing(ws),
    getTranslations("portal.doctorHome.setup"),
    getTranslations("portal.clinicDashboard.setup"),
    getTranslations("portal.directoryStatus"),
    getFormatter(),
  ]);
  const day = (iso: string) =>
    format.dateTime(dayDate(iso.slice(0, 10)), {
      day: "numeric",
      month: "short",
      year: "numeric",
      ...ist,
    });
  const todo: SetupItem[] = [];
  if (profile.ok) {
    const p = profile.data;
    if (p.review.state !== "approved")
      todo.push({
        key: "review",
        text: `${tSetup("profile")}: ${tSetup(`review.${p.review.state}`)}`,
        seg: "clinic/profile",
      });
    const pending = p.changes.filter((c) => c.status === "pending").length;
    if (pending > 0)
      todo.push({
        key: "changes",
        text: tSetup("changesWithHcq", { count: pending }),
        seg: "clinic/profile",
      });
    const l = p.licence;
    if (l.status === "expired" || l.status === "due_soon" || l.status === "unknown")
      todo.push({
        key: "licence",
        text: `${tSetup("licence")}: ${
          l.status === "due_soon" && l.expiresOn
            ? tSetup("licenceDueSoon", { date: day(l.expiresOn) })
            : tSetup(`licenceStatus.${l.status}`)
        }`,
        seg: "clinic/profile",
      });
  }
  if (hours.ok) {
    const h = todayHours(hours.data, new Date());
    const anyOpenDay = hours.data.weekly.some((d) => d.open);
    if (h.kind === "closedTemporarily")
      todo.push({ key: "hours", text: tSetup("closedTemporarily"), seg: "clinic/schedule" });
    else if (!anyOpenDay)
      todo.push({ key: "hours", text: t("hoursNotSet"), seg: "clinic/schedule" });
  }
  if (team.ok) {
    const s = summariseTeam(team.data);
    if (s.active <= 1 && s.invited === 0)
      todo.push({ key: "team", text: t("inviteTeam"), seg: "clinic/team" });
  }
  if (listing && !listing.listed)
    todo.push({
      key: "directory",
      text: t("directoryHidden"),
      seg: "clinic/profile",
      notes: [...new Set(listing.reasons.map(reasonKey))].map((r) => tDir(`reasons.${r}`)),
    });
  return todo;
}

"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  CalendarCheck,
  CalendarDays,
  IndianRupee,
  LoaderCircle,
  MapPin,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { cardClass } from "@/features/directory/clinic/chips";
import { Link, useRouter } from "@/i18n/navigation";
import {
  bookAppointment,
  holdVisitTime,
  rescheduleAppointment,
  type BookingError,
} from "./actions";
import { ERROR_PLAN, type Way } from "./booking/errors";
import { BookingNotice, CallClinic, OtherDoctors } from "./booking/notice";
import { PhoneBar } from "./booking/phone-bar";
import { useVisitWords, VisitTimes } from "./booking/slot-picker";
import {
  BOOKING_DAYS,
  chosenInstant,
  slotDate,
  slotDays,
  slotTime,
  type DayStateOf,
  type Slot,
} from "./booking/slots";
import { StepCard } from "./booking/step-card";
import {
  useRupees,
  useVisitTime,
  VisitRows,
  VisitSummary,
  type VisitClinic,
  type VisitDoctor,
} from "./booking/visit-summary";

type Step = 1 | 2 | 3;

/**
 * C7a, UI-P1 §7: when, who, then check and confirm. Pay at the clinic. Everything it shows as free, bookable or
 * priced comes from the page's own read; the database decides again when the person confirms. The chosen day and time
 * live in the address, so they survive a refresh and a sign-in.
 */
export function BookingForm({
  clinic,
  doctor,
  feePaise,
  cancelNoticeMinutes,
  slots,
  states,
  today,
  chosen = { date: null, time: null },
  profiles,
  change,
}: {
  clinic: VisitClinic & { phone?: string | undefined };
  doctor: VisitDoctor;
  feePaise: number;
  cancelNoticeMinutes: number;
  slots: Slot[];
  /** Why a day has no free times (DP3). */
  states?: DayStateOf[] | undefined;
  /** Today's IST date, from the server. */
  today: string;
  /** The day and time the address asked for; only a time that is still free is used. */
  chosen?: { date: string | null; time: string | null };
  profiles: { id: string; name: string; isSelf: boolean }[];
  /** C7b-1: moving an existing visit (the person is fixed). */
  change?: { id: string; patientName: string } | undefined;
}) {
  const t = useTranslations("booking");
  const router = useRouter();
  const when = useVisitTime();
  const rupees = useRupees();
  const words = useVisitWords();
  const days = useMemo(() => slotDays(slots, today, BOOKING_DAYS, states), [slots, today, states]);
  // DP3: someone arriving with a time (from a doctor's page, or after signing in) has done step 1. If the time is gone,
  // `at` below keeps them there.
  const [step, setStep] = useState<Step>(() => (!change && chosenInstant(chosen) ? 2 : 1));
  const [day, setDay] = useState<string | null>(
    () =>
      days.find((d) => d.date === chosen.date)?.date ??
      days.find((d) => d.slots.length > 0)?.date ??
      null,
  );
  const [startsAt, setStartsAt] = useState<string | null>(() => chosenInstant(chosen));
  const [profileId, setProfileId] = useState(
    profiles.find((p) => p.isSelf)?.id ?? profiles[0]?.id ?? "",
  );
  /** The fee the person has seen on the Confirm button. A different fee needs its own press. */
  const [agreedFee, setAgreedFee] = useState(feePaise);
  const [error, setError] = useState<BookingError | "choose" | "chooseTime" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startSending] = useTransition();
  const [refreshing, startRefresh] = useTransition();
  const sending = useRef(false);
  /** DP3: the time being kept, and until when. */
  const [held, setHeld] = useState<{ startsAt: string; until: string } | null>(null);
  const [holdOver, setHoldOver] = useState(false);
  /** What "Try again" repeats: the hold (step 2) or the booking (step 3). */
  const lastSent = useRef<"hold" | "confirm">("confirm");

  // The free times are compared as instants: the database and the browser write the same moment differently.
  const slot = startsAt
    ? (slots.find((s) => Date.parse(s.startsAt) === Date.parse(startsAt)) ?? null)
    : null;
  const gone = startsAt !== null && !slot;
  const at: Step = slot ? step : 1;
  const busy = pending || refreshing;
  const feeChanged = feePaise !== agreedFee;
  const patient = change?.patientName ?? profiles.find((p) => p.id === profileId)?.name ?? "";

  const heldNow =
    held && slot && Date.parse(held.startsAt) === Date.parse(slot.startsAt) ? held : null;
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setHoldOver(true), Date.parse(held.until) - Date.now());
    return () => clearTimeout(timer);
  }, [held]);

  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (!focusNext.current) return;
    const el = document.getElementById(focusNext.current);
    focusNext.current = null;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: "start" });
  });
  useEffect(() => {
    if (error) document.getElementById("booking-error")?.scrollIntoView?.({ block: "center" });
  }, [error]);

  const go = (to: Step) => {
    setError(null);
    setStep(to);
    focusNext.current = `booking-step-${to}`;
  };
  const remember = (date: string, time: string | null) => {
    const url = new URL(window.location.href);
    url.searchParams.set("date", date);
    if (time) url.searchParams.set("time", time);
    else url.searchParams.delete("time");
    window.history.replaceState(null, "", url);
  };
  const refresh = () => {
    setError(null);
    startRefresh(() => router.refresh());
  };

  const refused = (code: BookingError) => {
    const plan = ERROR_PLAN[code];
    setError(code);
    if (plan.dropTime) {
      setStartsAt(null);
      setStep(1);
      if (day) remember(day, null);
    }
    if (plan.refresh) startRefresh(() => router.refresh());
  };

  /** DP3: step 3 opens once the time is kept (or, when no hold can be had, without one). */
  const hold = () => {
    if (sending.current || !slot) return;
    sending.current = true;
    lastSent.current = "hold";
    setError(null);
    startSending(async () => {
      try {
        const r = await holdVisitTime({
          clinicReference: clinic.reference,
          doctorReference: doctor.reference,
          startsAt: slot.startsAt,
        });
        if (!r.ok) return refused(r.error);
        setHoldOver(false);
        setHeld(r.heldUntil ? { startsAt: slot.startsAt, until: r.heldUntil } : null);
        go(3);
      } catch {
        setError("unavailable");
      } finally {
        sending.current = false;
      }
    });
  };

  const confirm = () => {
    if (sending.current || !slot) return;
    if (!change && !profileId) return setError("choose");
    sending.current = true;
    lastSent.current = "confirm";
    setAgreedFee(feePaise);
    setError(null);
    startSending(async () => {
      try {
        const r = change
          ? await rescheduleAppointment({
              id: change.id,
              startsAt: slot.startsAt,
              expectedFeePaise: feePaise,
            })
          : await bookAppointment({
              profileId,
              clinicReference: clinic.reference,
              doctorReference: doctor.reference,
              startsAt: slot.startsAt,
              expectedFeePaise: feePaise,
            });
        if (r.ok) {
          setDone(r.reference);
          // D5: the confirmation is read back from the database and survives a refresh. Replaced, not pushed, so
          // Back never returns to a finished form.
          return router.replace(
            `/book/${clinic.reference}/${doctor.reference}?booked=${encodeURIComponent(r.id)}`,
          );
        }
        refused(r.error);
      } catch {
        setError("unavailable"); // the request never arrived (offline)
      } finally {
        sending.current = false;
      }
    });
  };

  // Shown for the moment the confirmation takes to load, and if it cannot be reached.
  if (done)
    return (
      <div
        role="status"
        className={cn(cardClass, "flex max-w-2xl flex-col items-start gap-3 p-5 md:p-6")}
      >
        <CalendarCheck aria-hidden="true" className="size-8 text-brand-blue" />
        <h2 className="text-lg font-bold text-ink">{change ? t("moved") : t("booked")}</h2>
        <p className="text-body">{t("bookedBody", { reference: done, fee: rupees(agreedFee) })}</p>
        <Button asChild>
          <Link href="/appointments">{t("seeAppointments")}</Link>
        </Button>
      </div>
    );

  const way: Record<Way, React.ReactNode> = {
    call: <CallClinic key="call" phone={clinic.phone} />,
    doctors: <OtherDoctors key="doctors" clinic={clinic.reference} />,
    appointments: (
      <Button key="appointments" asChild variant="outline">
        <Link href="/appointments">{t("seeAppointments")}</Link>
      </Button>
    ),
    day: (
      <Button key="day" type="button" variant="outline" onClick={() => go(1)}>
        {t("anotherDay")}
      </Button>
    ),
    time: (
      <Button key="time" type="button" variant="outline" onClick={() => go(1)}>
        {t("anotherTime")}
      </Button>
    ),
    retry: (
      <Button
        key="retry"
        type="button"
        variant="outline"
        onClick={() => (lastSent.current === "hold" ? hold() : confirm())}
      >
        {t("tryAgain")}
      </Button>
    ),
    refresh: (
      <Button key="refresh" type="button" variant="outline" onClick={refresh}>
        {t("refresh")}
      </Button>
    ),
  };
  const plan = error && error !== "choose" && error !== "chooseTime" ? ERROR_PLAN[error] : null;
  if (plan?.stop)
    return (
      <BookingNotice page alert actions={plan.ways.map((w) => way[w])}>
        {t(`errors.${error!}`, { name: patient })}
      </BookingNotice>
    );
  if (slots.length === 0)
    return (
      <BookingNotice page actions={[way.call, way.doctors]}>
        {t("noTimes")}
      </BookingNotice>
    );

  // One notice at a time. A fee the page has already re-read is shown as old and new, not as an error.
  const message =
    error === "fee_changed" && (feeChanged || refreshing)
      ? null
      : error
        ? t(`errors.${error}`, { name: patient })
        : gone
          ? t("timeGone")
          : null;

  const whenText = slot ? when(slot.startsAt) : null;
  const primary = (className: string) =>
    at === 3 ? (
      <Button type="button" size="lg" className={className} onClick={confirm} disabled={busy}>
        {busy && (
          <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
        )}
        {pending
          ? t("booking")
          : feeChanged
            ? t("confirmAt", { fee: rupees(feePaise) })
            : change
              ? t("confirmChange")
              : t("confirm")}
      </Button>
    ) : (
      <Button
        type="button"
        size="lg"
        className={className}
        disabled={busy}
        onClick={() => {
          if (!slot) return setError("chooseTime");
          if (at === 2) return hold();
          go(change ? 3 : 2);
        }}
      >
        {pending ? t("checking") : t("continue")}
      </Button>
    );

  const stateOf = (n: Step) => (n === at ? "open" : n < at ? "done" : "next");
  return (
    // A form of its own: while the page streams in, a second, hidden copy of these radios exists for a moment, and
    // React only leaves same-named radios alone when they belong to another form.
    <form
      onSubmit={(event) => event.preventDefault()}
      aria-busy={busy}
      className="grid items-start gap-3 md:gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
    >
      <div className="grid min-w-0 gap-3 md:gap-4">
        {change && (
          <p className="rounded-card border border-line bg-tint-blue px-4 py-3 font-medium text-ink">
            {t("changeFor", { name: change.patientName })}
          </p>
        )}
        {message && (
          <BookingNotice id="booking-error" alert actions={plan?.ways.map((w) => way[w])}>
            {message}
          </BookingNotice>
        )}
        {feeChanged && (
          <BookingNotice alert>
            {t("feeChanged", { old: rupees(agreedFee), new: rupees(feePaise) })}
          </BookingNotice>
        )}
        <ol className="grid min-w-0 gap-3 md:gap-4">
          <StepCard
            n={1}
            title={t("when")}
            state={stateOf(1)}
            answer={whenText && t("whenIst", { when: whenText })}
            onEdit={busy ? undefined : () => go(1)}
          >
            <VisitTimes
              days={days}
              today={today}
              day={day}
              startsAt={slot?.startsAt ?? null}
              clinic={clinic.name}
              onDay={(date) => {
                setDay(date);
                setStartsAt(null);
                setError(null);
                remember(date, null);
              }}
              onTime={(iso) => {
                setStartsAt(iso);
                setError(null);
                remember(slotDate(iso), slotTime(iso));
              }}
            />
            <p className="mt-3 text-sm text-body md:mt-4">
              {t("ist")} {t("reserved")}
            </p>
          </StepCard>

          <StepCard
            n={2}
            title={t("who")}
            state={change ? "done" : stateOf(2)}
            answer={patient}
            onEdit={change || busy ? undefined : () => go(2)}
          >
            <fieldset className="grid gap-2">
              <legend className="sr-only">{t("who")}</legend>
              {profiles.map((p) => (
                <label
                  key={p.id}
                  className={cn(
                    "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-blue",
                    profileId === p.id
                      ? "border-brand-blue bg-tint-blue"
                      : "border-line hover:border-brand-blue",
                  )}
                >
                  <input
                    type="radio"
                    name="profile"
                    value={p.id}
                    checked={profileId === p.id}
                    onChange={() => {
                      setProfileId(p.id);
                      setError(null);
                    }}
                    className="size-5 shrink-0 accent-brand-blue"
                  />
                  <span className="min-w-0 font-semibold break-words text-ink">
                    {p.isSelf ? t("myself", { name: p.name }) : p.name}
                  </span>
                </label>
              ))}
            </fieldset>
            <Link
              href="/account#family"
              aria-describedby="add-family-note"
              className="mt-1.5 inline-flex min-h-11 items-center text-sm font-semibold text-brand-blue underline-offset-4 hover:underline md:mt-3"
            >
              {t("addFamily")}
            </Link>
            <p id="add-family-note" className="text-sm text-body">
              {t("addFamilyNote")}
            </p>
          </StepCard>

          <StepCard n={3} title={t("checkTitle")} state={stateOf(3)}>
            <VisitRows
              rows={[
                {
                  Icon: CalendarDays,
                  label: t("time"),
                  value: whenText ? t("whenIst", { when: whenText }) : t("notChosen"),
                },
                { Icon: UserRound, label: t("patient"), value: patient },
                { Icon: Stethoscope, label: t("doctor"), value: doctor.name },
                {
                  Icon: MapPin,
                  label: t("clinic"),
                  value: clinic.name,
                  note: clinic.address,
                },
                {
                  Icon: IndianRupee,
                  label: t("fee"),
                  value: rupees(feePaise),
                  note: t("payAtClinic"),
                },
              ]}
            />
            <div className="mt-3.5 grid gap-1.5 border-t border-line pt-3 text-sm text-body md:mt-5 md:pt-4">
              <p role="status" className="font-medium text-ink">
                {!heldNow
                  ? t("reserved")
                  : holdOver
                    ? t("holdEnded")
                    : t("heldUntil", { time: words.time(heldNow.until) })}
              </p>
              <p>{t("shared")}</p>
              <p>{t("cancelRule", { hours: Math.ceil(cancelNoticeMinutes / 60) })}</p>
              <p>
                {t.rich("legal", {
                  terms: (text) => <LegalLink href="/terms">{text}</LegalLink>,
                  privacy: (text) => <LegalLink href="/privacy">{text}</LegalLink>,
                })}
              </p>
            </div>
            {primary("mt-5 hidden w-full md:inline-flex")}
          </StepCard>
        </ol>
      </div>
      <VisitSummary
        className={cn("lg:sticky lg:top-24", at === 3 && "max-lg:hidden")}
        doctor={doctor}
        clinic={clinic}
        startsAt={slot?.startsAt ?? null}
        feePaise={feePaise}
        action={at === 3 ? undefined : primary("hidden w-full md:inline-flex")}
      />
      <PhoneBar fee={rupees(feePaise)} when={whenText ?? t("notChosen")}>
        {primary("shrink-0 px-5")}
      </PhoneBar>
    </form>
  );
}

function LegalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      target="_blank"
      className="font-semibold text-brand-blue underline underline-offset-2"
    >
      {children}
    </Link>
  );
}

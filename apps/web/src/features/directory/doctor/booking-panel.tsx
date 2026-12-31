"use client";

import {
  createContext,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { LoaderCircle } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button, cn, Sheet, SheetContent, SheetTitle } from "@acurexpress/ui";
import { BookingNotice } from "@/features/appointments/booking/notice";
import { PhoneBar } from "@/features/appointments/booking/phone-bar";
import { useVisitWords, VisitTimes } from "@/features/appointments/booking/slot-picker";
import { slotDate, slotDays, slotTime } from "@/features/appointments/booking/slots";
import { checkVisitTime } from "@/features/appointments/check-visit-time";
import { OfferLine } from "@/features/offers/offer-line";
import { useOptionalAuth } from "@/features/auth/components/auth-provider";
import { getPathname, Link, useRouter } from "@/i18n/navigation";
import { cardClass } from "../clinic/chips";
import { firstChoice, nextTime, type BookingClinic } from "./model";
import { useRupees, useWhen } from "./next-time";

/**
 * Choosing a visit on a doctor's page (DP3): the panel beside the page and the phone sheet show one shared choice, so
 * they never disagree. What is free, bookable or priced comes from the server; Book asks it again before moving on.
 */
type Problem = "chooseTime" | "taken" | "changed" | "limited" | "failed";
interface VisitState {
  doctor: string;
  clinics: BookingClinic[];
  /** The doctor also consults online (not open yet anywhere). */
  online: boolean;
  now: string;
  clinic: BookingClinic | null;
  day: string | null;
  startsAt: string | null;
  problem: Problem | null;
  /** The time that was just lost, for the message. */
  lost: string | null;
  pending: boolean;
  chooseClinic: (reference: string) => void;
  chooseDay: (date: string) => void;
  chooseTime: (startsAt: string) => void;
  book: () => void;
  openSheet: (reference?: string) => void;
}
const Visit = createContext<VisitState | null>(null);
function useVisit(): VisitState {
  const visit = useContext(Visit);
  if (!visit) throw new Error("useVisit outside VisitProvider");
  return visit;
}

const firstDay = (c: BookingClinic | null) => {
  const next = c && nextTime(c);
  return next ? slotDate(next) : null;
};

export function VisitProvider({
  doctor,
  clinics: listed,
  online,
  now,
  children,
}: {
  doctor: string;
  clinics: BookingClinic[];
  online: boolean;
  /** ISO time of the request, so server and browser agree on "today". */
  now: string;
  children: ReactNode;
}) {
  const t = useTranslations("directory.doctor");
  const locale = useLocale();
  const router = useRouter();
  const auth = useOptionalAuth();
  /** What Book just read, over the page's own minute-old list. */
  const [fresh, setFresh] = useState<Record<string, Partial<BookingClinic>>>({});
  const clinics = useMemo(
    () => listed.map((c) => ({ ...c, ...fresh[c.reference] })),
    [listed, fresh],
  );
  const [reference, setReference] = useState(() => firstChoice(listed)?.reference ?? null);
  const clinic = clinics.find((c) => c.reference === reference) ?? null;
  const [day, setDay] = useState<string | null>(() => firstDay(firstChoice(listed)));
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const sending = useRef(false);
  const opener = useRef<HTMLElement | null>(null);

  const chooseClinic = (next: string) => {
    if (sending.current || next === reference) return;
    setReference(next);
    setDay(firstDay(clinics.find((c) => c.reference === next) ?? null));
    setStartsAt(null);
    setProblem(null);
  };
  const update = (more: Partial<BookingClinic>) => {
    if (reference) setFresh((f) => ({ ...f, [reference]: { ...f[reference], ...more } }));
  };

  const book = () => {
    if (sending.current || !clinic || clinic.feePaise === null) return;
    if (!startsAt) return setProblem("chooseTime");
    const time = startsAt;
    const fee = clinic.feePaise;
    sending.current = true;
    setProblem(null);
    start(async () => {
      try {
        const r = await checkVisitTime({
          clinicReference: clinic.reference,
          doctorReference: doctor,
          startsAt: time,
          expectedFeePaise: fee,
        });
        if (r.result === "free") {
          const query = { date: slotDate(time), time: slotTime(time) };
          const href = { pathname: `/book/${clinic.reference}/${doctor}`, query };
          const state = auth?.session?.state;
          // Signed out: sign in here, then on to the same time. Not known: /book has its own sign-in card.
          if (auth && state && state !== "signed_in" && state !== "unavailable") {
            setOpen(false);
            auth.openPanel({
              next: getPathname({ href, locale }),
              step: state === "needs_finish" ? "finish" : state === "step_up" ? "step_up" : "start",
            });
          } else router.push(href);
          return;
        }
        if (r.result === "taken" || r.result === "changed") update(r.fresh);
        if (r.result === "taken") {
          setLost(time);
          setStartsAt(null); // never another time chosen for them
        }
        if (r.result === "closed") update({ action: "booking_closed" });
        else if (r.result === "not_bookable") update({ action: "not_taking" });
        else setProblem(r.result);
      } catch {
        setProblem("failed"); // the request never arrived (offline)
      } finally {
        sending.current = false;
      }
    });
  };

  return (
    <Visit.Provider
      value={{
        doctor,
        clinics,
        online,
        now,
        clinic,
        day,
        startsAt,
        problem,
        lost,
        pending,
        chooseClinic,
        // While Book is asking about a time, the choice stays: the answer is about that time.
        chooseDay: (date) => {
          if (sending.current) return;
          if (date !== day) setStartsAt(null);
          setDay(date);
          setProblem(null);
        },
        chooseTime: (iso) => {
          if (sending.current) return;
          setStartsAt(iso);
          setProblem(null);
        },
        book,
        openSheet: (next) => {
          opener.current = document.activeElement as HTMLElement | null;
          if (next) chooseClinic(next);
          setOpen(true);
        },
      }}
    >
      {children}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          closeLabel={t("sheetClose")}
          aria-describedby={undefined}
          className="h-auto max-h-[92dvh]"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
        >
          <span
            aria-hidden="true"
            className="absolute top-1.5 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-line md:hidden"
          />
          <SheetTitle className="border-b border-line px-4 py-3.5 text-lg leading-7">
            {t("panel.title")}
          </SheetTitle>
          <VisitPicker sheet />
        </SheetContent>
      </Sheet>
    </Visit.Provider>
  );
}

/** Clinic visit, or online consultation (coming soon). Shown in every state. */
function VisitTypeSwitch({ clinicVisits, online }: { clinicVisits: boolean; online: boolean }) {
  const t = useTranslations("directory.doctor");
  return (
    <ul className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-tint-blue-soft p-1 text-center text-sm">
      <li
        className={cn(
          "grid min-h-11 place-content-center rounded-md px-1",
          clinicVisits ? "border border-line bg-panel font-semibold text-brand-blue" : "text-body",
        )}
      >
        {t("panel.clinicVisit")}
      </li>
      <li className="grid min-h-11 place-content-center px-1 leading-4 text-body">
        {t("panel.online")}
        <span className="block text-[13px]">
          {online ? t("panel.soon") : t("panel.notOffered")}
        </span>
      </li>
    </ul>
  );
}

function ClinicSelect() {
  const t = useTranslations("directory.doctor");
  const rupees = useRupees();
  const id = useId();
  const { clinics, clinic, chooseClinic } = useVisit();
  if (!clinic) return null;
  const label = (c: BookingClinic) => (c.city ? `${c.name}, ${c.city}` : c.name);
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0 flex-1">
        {clinics.length > 1 ? (
          <>
            <label htmlFor={id} className="text-[13px] leading-5 text-body">
              {t("panel.selectClinic")}
            </label>
            <select
              id={id}
              value={clinic.reference}
              onChange={(e) => chooseClinic(e.target.value)}
              className="mt-1 h-11 w-full cursor-pointer rounded-lg border border-input bg-panel px-2 text-sm font-semibold text-ink"
            >
              {clinics.map((c) => (
                <option key={c.reference} value={c.reference}>
                  {label(c)}
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            <p className="text-[13px] leading-5 text-body">{t("panel.clinic")}</p>
            <p className="text-sm font-semibold break-words text-ink">{label(clinic)}</p>
          </>
        )}
      </div>
      {clinic.feePaise !== null && (
        <p className="shrink-0 pb-1.5 text-2xl leading-8 font-bold text-ink tabular-nums">
          <span className="sr-only">{t("fee")}: </span>
          {rupees(clinic.feePaise)}
        </p>
      )}
    </div>
  );
}

function VisitPicker({ sheet = false }: { sheet?: boolean }) {
  const t = useTranslations("directory.doctor");
  const tb = useTranslations("booking");
  const rupees = useRupees();
  const words = useVisitWords();
  const visit = useVisit();
  const form = useRef<HTMLFormElement>(null);
  const { clinic, clinics, online, now, startsAt, problem, pending } = visit;
  const today = slotDate(now);
  const days = useMemo(
    () =>
      slotDays(
        (clinic?.starts ?? []).map((s) => ({ startsAt: s })),
        today,
        undefined,
        clinic?.states,
      ),
    [clinic, today],
  );
  const bookable = clinic?.action === "book" && clinic.feePaise !== null;
  const canChoose = bookable && nextTime(clinic) !== null;
  const message =
    problem === "chooseTime"
      ? tb("errors.chooseTime")
      : problem === "taken" && visit.lost
        ? tb("justTaken", { time: words.time(visit.lost) })
        : problem === "changed" && clinic?.feePaise
          ? tb("feeNow", { fee: rupees(clinic.feePaise) })
          : problem === "limited"
            ? tb("checkLimited")
            : problem === "failed"
              ? tb("checkFailed")
              : null;
  // A day without free times has its own button ("Next available"), so no second one below it.
  const emptyDay = days.find((d) => d.date === visit.day)?.slots.length === 0 && !startsAt;
  const pad = sheet ? "px-4" : "";
  return (
    // Its own form: the panel stays in the page (hidden on phones) while the sheet is open, and same-named radios are
    // separate only in separate forms.
    <form
      ref={form}
      aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault();
        if (!startsAt) form.current?.querySelector<HTMLInputElement>('input[name="time"]')?.focus();
        visit.book();
      }}
      className={cn("grid min-w-0 gap-3.5", sheet && "pt-4")}
    >
      {message && (
        <div className={pad}>
          <BookingNotice alert>{message}</BookingNotice>
        </div>
      )}
      <div className={cn("grid min-w-0 gap-3.5", pad)}>
        <VisitTypeSwitch clinicVisits={clinics.length > 0} online={online} />
        {!clinic ? (
          <p className="text-sm text-ink">
            {online ? t("panel.onlineOnly") : t("panel.noClinics")}
          </p>
        ) : (
          <>
            <ClinicSelect />
            {clinic.offer && <OfferLine offer={clinic.offer} />}
            {canChoose ? (
              <VisitTimes
                key={clinic.reference}
                days={days}
                today={today}
                day={visit.day}
                startsAt={startsAt}
                clinic={clinic.name}
                onDay={visit.chooseDay}
                onTime={visit.chooseTime}
              />
            ) : (
              <>
                <p role="status" className="rounded-lg bg-tint-blue-soft p-3 text-sm text-ink">
                  {clinic.action === "book" ? t("noFreeTimes") : t(`panel.${clinic.action}`)}
                </p>
                <Button asChild variant="outline" className="w-full">
                  <Link href={`/clinics/${clinic.reference}`}>{t("panel.contact")}</Link>
                </Button>
              </>
            )}
          </>
        )}
      </div>
      {canChoose && !emptyDay && clinic.feePaise !== null ? (
        <div
          className={cn(
            "grid gap-2",
            sheet &&
              "sticky bottom-0 border-t border-line bg-panel px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
          )}
        >
          <Button type="submit" disabled={pending} className="min-h-12 w-full text-base">
            {pending && (
              <LoaderCircle
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            )}
            {pending
              ? tb("checking")
              : startsAt
                ? tb("bookAt", { when: words.full(startsAt) })
                : tb("chooseTime")}
          </Button>
          <p className="text-center text-[13px] leading-5 text-body">
            {t("payAtClinic", { amount: rupees(clinic.feePaise) })}
            {clinic.cancelMinutes && (
              <> · {t("panel.cancelUntil", { hours: Math.ceil(clinic.cancelMinutes / 60) })}</>
            )}
          </p>
        </div>
      ) : (
        sheet && <div className="pb-4" />
      )}
    </form>
  );
}

/** The panel beside the page, from md up. */
export function BookingPanel() {
  const t = useTranslations("directory.doctor");
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(cardClass, "p-4")} data-booking-panel>
      <h2 id={id} className="sr-only">
        {t("panel.title")}
      </h2>
      <VisitPicker />
    </section>
  );
}

/** Phones: a clinic's own way in. Opens the sheet on that clinic. */
export function ClinicBookButton({ clinic, name }: { clinic: string; name: string }) {
  const t = useTranslations("directory.doctor");
  const { openSheet } = useVisit();
  return (
    <Button
      type="button"
      variant="outline"
      aria-haspopup="dialog"
      className="md:hidden"
      onClick={() => openSheet(clinic)}
    >
      {t("book")}
      <span className="sr-only">: {name}</span>
    </Button>
  );
}

/** Phones: fee, next free time and the button that opens the sheet. Hidden when nothing can be booked. */
export function BookingBar() {
  const t = useTranslations("directory.doctor");
  const rupees = useRupees();
  const { clinics, clinic, now, openSheet } = useVisit();
  const when = useWhen(new Date(now));
  const open = clinics.filter((c) => c.action === "book");
  // The clinic already chosen, so the bar and the sheet it opens name the same fee and time.
  const shown = open.find((c) => c.reference === clinic?.reference) ?? firstChoice(open);
  if (!shown) return null;
  const next = nextTime(shown);
  return (
    <PhoneBar
      fee={shown.feePaise === null ? "" : rupees(shown.feePaise)}
      when={next ? t("next", { when: when(next) }) : t("noFreeTimes")}
      whenClassName={next ? "text-available" : undefined}
    >
      <Button
        type="button"
        aria-haspopup="dialog"
        className="min-h-12 px-6"
        onClick={() => openSheet(shown.reference)}
      >
        {t("bookShort")}
      </Button>
    </PhoneBar>
  );
}

"use server";

import { getFlags, visitTimeCheckInput } from "@acurexpress/core";
import { getFreeSlots } from "@acurexpress/db/directory";
import { createClient } from "@acurexpress/db/server";
import { authState } from "@/features/auth/server/auth-state";
import { istNow } from "@/features/directory/clinic/time";
import { directoryGate } from "@/features/directory/server";
import { BOOKING_DAYS, withOwnHold, type DayStateOf } from "./booking/slots";
import { loadOwnHold } from "./own-hold";

/** What the panel shows for one clinic, read just now. */
export interface FreshTimes {
  starts: string[];
  states: DayStateOf[];
  feePaise: number;
}
export type VisitTimeCheck =
  | { result: "free" }
  | { result: "taken" | "changed"; fresh: FreshTimes }
  | { result: "closed" | "not_bookable" | "limited" | "failed" };

/**
 * DP3 §9.3: is this time still free at this fee? Asked when someone presses Book on a doctor's page, signed in or not,
 * so the page's minute-old list never sends anyone to a time that is gone. It changes nothing; the hold and the booking
 * decide again.
 */
export async function checkVisitTime(input: unknown): Promise<VisitTimeCheck> {
  if (!getFlags().clinicBooking) return { result: "closed" };
  const p = visitTimeCheckInput.safeParse(input);
  if (!p.success) return { result: "failed" };
  const gate = await directoryGate();
  if (gate !== "ok") return { result: gate === "limited" ? "limited" : "failed" };
  const { clinicReference, doctorReference, startsAt, expectedFeePaise } = p.data;
  const [free, hold] = await Promise.all([
    getFreeSlots(clinicReference, doctorReference, istNow(new Date()).date, BOOKING_DAYS),
    ownHold(),
  ]);
  if (!free) return { result: "failed" };
  if (!free.bookable || free.fee_paise === undefined)
    return { result: free.reason === "closed" ? "closed" : "not_bookable" };
  const slots = withOwnHold(
    free.slots.map((s) => ({ startsAt: s.starts_at })),
    hold,
    clinicReference,
    doctorReference,
  );
  const fresh: FreshTimes = {
    starts: slots.map((s) => s.startsAt),
    states: free.days ?? [],
    feePaise: free.fee_paise,
  };
  if (!slots.some((s) => Date.parse(s.startsAt) === Date.parse(startsAt)))
    return { result: "taken", fresh };
  return free.fee_paise === expectedFeePaise ? { result: "free" } : { result: "changed", fresh };
}

async function ownHold() {
  const supabase = await createClient();
  const auth = await authState(supabase);
  return auth.state === "signed_in" ? loadOwnHold(supabase) : null;
}

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { asUser, mail, seed, selfProfile, TOMORROW, type Ids } from "./booking-fixture";
import { localSql, purgeTestUsers } from "./local-db";

/**
 * BP0a B5 (docs/specs/booking-bp0a.md §6 B5): booking writes racing the clinic, doctor and staff writes, on real
 * database connections against the LOCAL stack only (the localSql guards refuse anything else). No browser.
 *
 * Each case uses three psql sessions: controller C holds advisory lock 4242 (the barrier); worker A takes its first
 * locks, then waits on the barrier; worker B starts and is either seen waiting on A or finishes; then C is ended,
 * which releases A. Before BP0a, R1-R3 deadlocked (40P01) and R6 let a booking slip past a suspension; R4-R5 always
 * passed. Each case has its own clinic, doctor and patients (synthetic @example.test users, purged afterwards).
 */
// Cases are independent (each seeds its own clinic and doctor); the suite runs on one worker.

const BARRIER = 4242;

function container(): string {
  const config = readFileSync(join(process.cwd(), "..", "..", "supabase", "config.toml"), "utf8");
  const id = /^project_id\s*=\s*"([^"]+)"/m.exec(config)?.[1];
  if (!id) throw new Error("project_id missing in supabase/config.toml");
  localSql("select 1"); // the local-only guards
  return `supabase_db_${id}`;
}

type Result = { code: number | null; out: string; err: string };

/** One psql session running `sql` to the end (ON_ERROR_STOP: the first error ends it). */
function session(name: string, sql: string): Promise<Result> {
  const child = spawn(
    "docker",
    [
      "exec",
      "-i",
      "-e",
      `PGAPPNAME=bp0a-${name}`,
      container(),
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-X",
      "-q",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  let out = "";
  let err = "";
  child.stdout.on("data", (d: Buffer) => (out += d.toString()));
  child.stderr.on("data", (d: Buffer) => (err += d.toString()));
  child.stdin.end(sql);
  return new Promise((resolve) => child.on("close", (code) => resolve({ code, out, err })));
}

async function until(what: string, check: () => boolean, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const waiting = (name: string) =>
  localSql(`select exists (select 1 from pg_stat_activity a join pg_locks l on l.pid = a.pid
    where a.application_name = 'bp0a-${name}' and not l.granted)`).trim() === "t";
const holdsBarrier = () =>
  localSql(`select exists (select 1 from pg_stat_activity a join pg_locks l on l.pid = a.pid
    where a.application_name = 'bp0a-C' and l.locktype = 'advisory' and l.objid = ${BARRIER} and l.granted)`).trim() ===
  "t";

/** Runs A (paused at the barrier after its first locks) against B, and returns both outcomes. */
async function race(aSql: string, bSql: string): Promise<{ a: Result; b: Result }> {
  const c = session("C", `select pg_advisory_lock(${BARRIER}); select pg_sleep(60);`);
  await until("the barrier", holdsBarrier);
  const a = session("A", aSql);
  await until("A at the barrier", () => waiting("A"));
  let bDone = false;
  const b = session("B", bSql).then((r) => {
    bDone = true;
    return r;
  });
  await until("B waiting or done", () => bDone || waiting("B"));
  localSql(
    `select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'bp0a-C'`,
  );
  const [ra, rb] = await Promise.all([a, b]);
  await c;
  return { a: ra, b: rb };
}

const deadlock = (r: Result) => /deadlock detected/.test(r.err);
const errorOf = (r: Result) => /ERROR:\s+(\S+)/.exec(r.err)?.[1] ?? null;

function book(tag: string, who: string, ids: Ids, time: string): string {
  return `${asUser(mail(tag, who))}
    select public.book_clinic_appointment('${selfProfile(mail(tag, who))}', '${ids.clinicRef}', '${ids.doctorRef}', ${TOMORROW(time)}, 50000);`;
}

function visit(ids: Ids, time: string): { id: string; status: string; flagged: boolean } | null {
  const row = localSql(`select id, status, attention_at is not null from public.appointments
    where doctor_id = '${ids.doctor}' and starts_at = ${TOMORROW(time)} order by created_at desc limit 1`).trim();
  if (!row) return null;
  const [id, status, flagged] = row.split("|") as [string, string, string];
  return { id, status, flagged: flagged === "t" };
}

let previousOpen = "0";

/** purgeTestUsers also removes the clinic hours and record events these cases write. */
const cleanup = () => purgeTestUsers();

test.beforeAll(() => {
  cleanup();
  previousOpen = localSql(
    `select coalesce((select int_value from public.app_settings where key = 'clinic_booking_open'), 0)`,
  ).trim();
  localSql(`update public.app_settings set int_value = 1 where key = 'clinic_booking_open'`);
});

test.afterAll(() => {
  localSql(
    `update public.app_settings set int_value = ${Number(previousOpen) === 1 ? 1 : 0} where key = 'clinic_booking_open'`,
  );
  cleanup();
});

test("R1 a patient moving a visit while the clinic ends the doctor link: no deadlock, the move is refused", async () => {
  const ids = seed("r1");
  localSql(`begin; ${book("r1", "p1", ids, "10:00")} commit;`);
  const before = visit(ids, "10:00");
  expect(before?.status).toBe("confirmed");
  const { a, b } = await race(
    `begin;
     select public.partner_lock('${ids.clinic}'); select public.partner_lock('${ids.doctor}');
     select pg_advisory_xact_lock(${BARRIER});
     ${asUser(mail("r1", "oc"))}
     select public.end_clinic_doctor_link('${ids.clinicApp}', '${ids.link}', 'Test end for the concurrency check');
     commit;`,
    `begin; ${asUser(mail("r1", "p1"))}
     select public.reschedule_my_appointment('${before?.id}', ${TOMORROW("10:30")}, 50000); commit;`,
  );
  expect(deadlock(a) || deadlock(b), `A: ${a.err} B: ${b.err}`).toBe(false);
  expect(a.code, a.err).toBe(0);
  // The ended link is gone (not_found) or no longer bookable: either way the whole move is undone.
  expect(["not_found", "not_bookable"]).toContain(errorOf(b));
  const after = visit(ids, "10:00");
  expect(after?.status).toBe("confirmed");
  expect(after?.flagged).toBe(true);
});

test("R2 a booking while the clinic switches the doctor's visits off: no deadlock", async () => {
  const ids = seed("r2");
  const { a, b } = await race(
    `begin;
     select public.partner_lock('${ids.clinic}');
     select pg_advisory_xact_lock(${BARRIER});
     ${asUser(mail("r2", "oc"))}
     select public.set_clinic_doctor_visits('${ids.clinicApp}', '${ids.link}', true);  -- p_off
     commit;`,
    `begin; ${book("r2", "p1", ids, "10:00")} commit;`,
  );
  expect(deadlock(a) || deadlock(b), `A: ${a.err} B: ${b.err}`).toBe(false);
  expect(a.code, a.err).toBe(0);
  expect(b.code === 0 || errorOf(b) === "not_bookable", b.err).toBe(true);
});

test("R3 a patient cancelling while HCQ closes the clinic: no deadlock, the visit ends cancelled", async () => {
  const ids = seed("r3");
  localSql(`begin; ${book("r3", "p1", ids, "10:00")} commit;`);
  const before = visit(ids, "10:00");
  const { a, b } = await race(
    `begin;
     select public.partner_lock('${ids.clinic}');
     select pg_advisory_xact_lock(${BARRIER});
     ${asUser(mail("r3", "staff"), "aal2")}
     select public.admin_clinic_lifecycle('${ids.clinic}', 'close', 'Test closure for the concurrency check');
     commit;`,
    `begin; ${asUser(mail("r3", "p1"))} select public.cancel_my_appointment('${before?.id}'); commit;`,
  );
  expect(deadlock(a) || deadlock(b), `A: ${a.err} B: ${b.err}`).toBe(false);
  expect(a.code, a.err).toBe(0);
  expect(b.code, b.err).toBe(0);
  expect(visit(ids, "10:00")?.status).toBe("cancelled");
});

test("R4 two patients racing for the last slot: exactly one booking", async () => {
  const ids = seed("r4");
  const { a, b } = await race(
    `begin; ${book("r4", "p1", ids, "11:00")}
     reset role; select pg_advisory_xact_lock(${BARRIER}); commit;`,
    `begin; ${book("r4", "p2", ids, "11:00")} commit;`,
  );
  expect(a.code, a.err).toBe(0);
  expect(errorOf(b)).toBe("slot_taken");
  expect(
    localSql(`select count(*) from public.appointments where doctor_id = '${ids.doctor}'
    and starts_at = ${TOMORROW("11:00")} and status = 'confirmed'`).trim(),
  ).toBe("1");
});

test("R4b two patients racing to hold the last slot: one hold, and only its owner can book (DP3)", async () => {
  const ids = seed("r4b");
  const hold = (who: string) => `${asUser(mail("r4b", who))}
    select public.hold_clinic_slot('${ids.clinicRef}', '${ids.doctorRef}', ${TOMORROW("11:00")});`;
  const { a, b } = await race(
    `begin; ${hold("p1")}
     reset role; select pg_advisory_xact_lock(${BARRIER}); commit;`,
    `begin; ${hold("p2")} commit;`,
  );
  expect(a.code, a.err).toBe(0);
  expect(a.out).toContain("expires_at");
  expect(b.code, b.err).toBe(0);
  expect(b.out).toMatch(/"refused": "slot_taken"/);
  expect(
    localSql(`select count(*) from public.slot_holds where doctor_id = '${ids.doctor}'`).trim(),
  ).toBe("1");
  const late = await session("late", `begin; ${book("r4b", "p2", ids, "11:00")} commit;`);
  expect(errorOf(late)).toBe("slot_taken");
  const owner = await session("owner", `begin; ${book("r4b", "p1", ids, "11:00")} commit;`);
  expect(owner.code, owner.err).toBe(0);
});

test("R5 a patient cancelling while the clinic cancels: one wins, the other is told", async () => {
  const ids = seed("r5");
  localSql(`begin; ${book("r5", "p1", ids, "10:00")} commit;`);
  const before = visit(ids, "10:00");
  const { a, b } = await race(
    `begin; ${asUser(mail("r5", "oc"))}
     select public.set_clinic_appointment_status('${ids.clinicApp}', '${before?.id}', 'cancelled', 'doctor_unavailable');
     reset role; select pg_advisory_xact_lock(${BARRIER}); commit;`,
    `begin; ${asUser(mail("r5", "p1"))} select public.cancel_my_appointment('${before?.id}'); commit;`,
  );
  expect(a.code, a.err).toBe(0);
  expect(["already_decided", "invalid_transition"]).toContain(errorOf(b));
  expect(visit(ids, "10:00")?.status).toBe("cancelled");
});

test("R6 a first booking while HCQ suspends the doctor: never a live, unflagged visit", async () => {
  const ids = seed("r6");
  const { a, b } = await race(
    `begin;
     update public.partner_applications set status = 'suspended'
     where id = (select application_id from public.partners where id = '${ids.doctor}');
     select pg_advisory_xact_lock(${BARRIER});
     commit;`,
    `begin; ${book("r6", "p1", ids, "10:00")} commit;`,
  );
  expect(a.code, a.err).toBe(0);
  const v = visit(ids, "10:00");
  if (b.code === 0) expect(v?.flagged, "a booking that got in must be flagged").toBe(true);
  else expect(errorOf(b)).toBe("not_bookable");
});

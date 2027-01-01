import { screen, within } from "@testing-library/react";
import { createFormatter, createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";
import { renderWithIntl } from "@/test/render";
import { AppointmentDetail } from "./appointment-detail";
import {
  loadAppointmentDetail,
  parseAppointmentDetail,
  type PatientAppointmentDetail,
} from "./data";
import { timelineSteps } from "./timeline";

vi.mock("./cancel-button", () => ({
  CancelButton: () => <button type="button">Cancel visit</button>,
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (o: { namespace?: string }) =>
    createTranslator({ locale: "en", messages: en, namespace: o.namespace as never }),
  getFormatter: async () => createFormatter({ locale: "en", timeZone: "Asia/Kolkata" }),
}));
const flags = vi.hoisted(() => ({ clinicBooking: true }));
vi.mock("@acurexpress/core", async (orig) => ({
  ...(await orig<typeof import("@acurexpress/core")>()),
  getFlags: () => flags,
}));

const raw = (over: Record<string, unknown> = {}) => ({
  id: "6f0c5a3e-1111-4222-8333-444455556666",
  reference: "APT-TESTAAAA",
  patient_name: "Test Patient",
  doctor: { reference: "DOC-AAAAAA", name: "Dr Test", speciality: "Paediatrics" },
  clinic: {
    reference: "CLN-AAAAAA",
    name: "Test Clinic",
    address: "12 Test Street, Bhopal, 462001",
    listed: true,
    logo: null,
  },
  starts_at: "2027-01-02T05:30:00Z",
  ends_at: "2027-01-02T06:00:00Z",
  fee_paise: 50000,
  payment_mode: "pay_at_clinic",
  status: "confirmed",
  cancelled_side: null,
  cancel_code: null,
  can_cancel: true,
  can_reschedule: true,
  created_at: "2026-12-26T15:44:00Z",
  directions: { lat: 23.25991, lng: 77.41262 },
  phase: "ahead",
  history: [{ event: "booked", at: "2026-12-26T15:44:00Z", side: "patient" }],
  ...over,
});
const detail = (over: Record<string, unknown> = {}) =>
  parseAppointmentDetail(raw(over)) as PatientAppointmentDetail;

describe("parseAppointmentDetail (PA1 §5.1)", () => {
  it("reads a good row", () => {
    const d = detail();
    expect(d).toMatchObject({
      reference: "APT-TESTAAAA",
      phase: "ahead",
      directions: { lat: 23.25991 },
    });
    expect(d.clinic.listed).toBe(true);
    expect(d.history).toEqual([{ event: "booked", at: "2026-12-26T15:44:00Z", side: "patient" }]);
  });
  it("drops unknown events and sides, and bad pins", () => {
    const d = detail({
      history: [
        { event: "teleported", at: "2026-12-26T15:44:00Z", side: "patient" },
        { event: "cancelled", at: "2026-12-27T10:00:00Z", side: "martian" },
      ],
      directions: { lat: 123, lng: 77 },
    });
    expect(d.history).toEqual([{ event: "cancelled", at: "2026-12-27T10:00:00Z", side: null }]);
    expect(d.directions).toBeNull();
  });
  it("refuses a row with an unknown phase or status", () => {
    expect(parseAppointmentDetail(raw({ phase: "soon" }))).toBeNull();
    expect(parseAppointmentDetail(raw({ status: "lost" }))).toBeNull();
    expect(parseAppointmentDetail(null)).toBeNull();
  });
});

describe("loadAppointmentDetail (PA1 §5.1)", () => {
  const client = (
    answers: { data: unknown; error: { message?: string; code?: string } | null }[],
  ) => {
    const rpc = vi.fn(async () => answers.shift() ?? { data: null, error: null });
    return { client: { rpc } as never, rpc };
  };
  it("not_found and invalid_input give not_found", async () => {
    for (const message of ["not_found", "invalid_input"]) {
      const { client: c } = client([{ data: null, error: { message } }]);
      await expect(loadAppointmentDetail(c, "x")).resolves.toBe("not_found");
    }
  });
  it("any other error gives null, after one retry when busy", async () => {
    const { client: c, rpc } = client([
      { data: null, error: { message: "deadlock detected", code: "40P01" } },
      { data: null, error: { message: "function does not exist", code: "42883" } },
    ]);
    await expect(loadAppointmentDetail(c, "x")).resolves.toBeNull();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("a good answer is parsed", async () => {
    const { client: c, rpc } = client([{ data: raw(), error: null }]);
    await expect(loadAppointmentDetail(c, "abc")).resolves.toMatchObject({
      reference: "APT-TESTAAAA",
    });
    expect(rpc).toHaveBeenCalledWith("my_appointment_detail", { p_id: "abc" });
  });
});

describe("timelineSteps (PA1 §5.2)", () => {
  const keys = (d: PatientAppointmentDetail) => timelineSteps(d).map((s) => `${s.key}:${s.state}`);
  it("a booked visit to come: booked, then arrive and visit next", () => {
    expect(keys(detail())).toEqual(["events.booked:done", "steps.arrive:next", "steps.visit:next"]);
  });
  it("after arrival only the visit is next", () => {
    expect(
      keys(
        detail({
          status: "checked_in",
          history: [
            { event: "booked", at: "2026-12-26T15:44:00Z", side: "patient" },
            { event: "checked_in", at: "2027-01-02T05:20:00Z", side: "clinic" },
          ],
        }),
      ),
    ).toEqual(["events.booked:done", "events.checked_in:done", "steps.visit:next"]);
  });
  it("a passed visit gets a note, never a next step", () => {
    expect(keys(detail({ phase: "awaiting" }))).toEqual([
      "events.booked:done",
      "steps.awaiting:note",
    ]);
    expect(keys(detail({ phase: "unrecorded" }))).toEqual([
      "events.booked:done",
      "steps.unrecorded:note",
    ]);
  });
  it("a closed visit adds nothing; cancellations name the side", () => {
    for (const [side, key] of [
      ["patient", "events.cancelled_patient"],
      ["clinic", "events.cancelled_clinic"],
      ["doctor", "events.cancelled_doctor"],
      ["hcq", "events.cancelled_hcq"],
      [null, "events.cancelled"],
    ] as const) {
      expect(
        keys(
          detail({
            status: "cancelled",
            phase: "closed",
            history: [{ event: "cancelled", at: "2026-12-27T10:00:00Z", side }],
          }),
        ),
      ).toEqual([`${key}:done`]);
    }
  });
  it("every key has an English string", () => {
    const d = en.appointments.detail as Record<string, unknown>;
    const has = (k: string) =>
      k.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown> | undefined)?.[p], d);
    for (const e of ["booked", "rescheduled", "checked_in", "completed", "no_show", "moved_away"])
      expect(has(`events.${e}`)).toBeTypeOf("string");
    for (const s of ["arrive", "visit", "awaiting", "unrecorded"])
      expect(has(`steps.${s}`)).toBeTypeOf("string");
  });
});

describe("AppointmentDetail (PA1 §5.3)", () => {
  beforeEach(() => {
    flags.clinicBooking = true;
  });
  const show = async (over: Record<string, unknown> = {}) =>
    renderWithIntl(await AppointmentDetail({ d: detail(over), locale: "en" }));

  it("shows the visit, the clinic, the doctor and a new-tab Maps link by the pin", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/2 Jan 2027|Jan 2, 2027/);
    expect(screen.getByText("Test Clinic")).toBeInTheDocument();
    expect(screen.getByText("Dr Test")).toBeInTheDocument();
    expect(screen.getByText("APT-TESTAAAA")).toBeInTheDocument();
    const maps = screen.getByRole("link", { name: /Get directions/ });
    expect(maps).toHaveAttribute(
      "href",
      "https://www.google.com/maps/dir/?api=1&destination=23.259910,77.412620",
    );
    expect(maps).toHaveAttribute("target", "_blank");
    expect(maps).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "Change time" })).toHaveAttribute(
      "href",
      "/book/CLN-AAAAAA/DOC-AAAAAA?change=6f0c5a3e-1111-4222-8333-444455556666",
    );
    expect(screen.getByRole("button", { name: /Cancel visit/ })).toBeInTheDocument();
    const timeline = within(screen.getByRole("region", { name: "What happened" }));
    expect(timeline.getAllByRole("listitem")).toHaveLength(3);
    expect(document.querySelector("img")).toBeNull();
  });

  it("goes by address without a pin, and hides actions the server refuses", async () => {
    await show({ directions: null, can_cancel: false, can_reschedule: false });
    expect(screen.getByRole("link", { name: /Get directions/ })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/dir/?api=1&destination=12%20Test%20Street%2C%20Bhopal%2C%20462001",
    );
    expect(screen.queryByRole("link", { name: "Change time" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel visit/ })).toBeNull();
  });

  it("the doctor's and the clinic's names open their pages; a clinic out of the directory stays plain text", async () => {
    const { unmount } = await show();
    expect(screen.getByRole("link", { name: "Dr Test" })).toHaveAttribute(
      "href",
      "/doctors/DOC-AAAAAA",
    );
    const clinic = raw().clinic;
    expect(screen.getByRole("link", { name: clinic.name })).toHaveAttribute(
      "href",
      "/clinics/CLN-AAAAAA",
    );
    unmount();
    await show({ clinic: { ...clinic, listed: false, logo: null } });
    expect(screen.queryByRole("link", { name: clinic.name })).toBeNull();
    expect(screen.getByText(clinic.name)).toBeInTheDocument();
  });

  it("Change time also needs the clinicBooking flag", async () => {
    flags.clinicBooking = false;
    await show();
    expect(screen.queryByRole("link", { name: "Change time" })).toBeNull();
  });

  it("a passed visit says so and offers no directions", async () => {
    await show({ phase: "awaiting", can_cancel: false, can_reschedule: false });
    expect(screen.getByText("Visit time passed")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Get directions/ })).toBeNull();
    expect(screen.getByText("The clinic hasn't recorded this visit yet")).toBeInTheDocument();
  });

  it("shows the approved logo only when there is one", async () => {
    await show({ clinic: { ...raw().clinic, logo: "1a2b3c4d" } });
    expect(document.querySelector("img")).toHaveAttribute(
      "src",
      "/api/directory/logo/CLN-AAAAAA?v=1a2b3c4d",
    );
  });

  it("a moved-in visit labels its date 'Moved here'", async () => {
    await show({
      history: [{ event: "rescheduled", at: "2026-12-26T15:44:00Z", side: "patient" }],
    });
    expect(screen.getByText("Moved here")).toBeInTheDocument();
    expect(screen.getByText("Moved here from an earlier time")).toBeInTheDocument();
  });

  const offer = {
    discount_paise: 10000,
    to_pay_paise: 40000,
    offer: { title_en: "Test 100 off", title_hi: "Test 100 off (hi)" },
  };
  it("OF1: says what to pay for a visit with an offer, whatever the flags say", async () => {
    await show(offer);
    const booking = within(screen.getByRole("region", { name: "Booking" }));
    expect(booking.getByText("Test 100 off")).toBeInTheDocument();
    expect(booking.getByText("Pay at the clinic").nextSibling).toHaveTextContent("₹400");
    expect(screen.queryByRole("link", { name: /Report a problem/ })).toBeNull();
  });
  it("OF1: a completed one says what was paid, with a way to report a problem", async () => {
    await show({ ...offer, status: "completed", phase: "closed", can_cancel: false });
    expect(screen.getByText("You paid ₹400 at the clinic.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Report a problem/ })).toHaveAttribute(
      "href",
      "/support",
    );
  });
  it("OF1: a cancelled one never asks for money", async () => {
    await show({ ...offer, status: "cancelled", phase: "closed" });
    expect(screen.getByText("−₹100")).toBeInTheDocument();
    expect(screen.queryByText("Pay at the clinic")).toBeNull();
  });
  it.each([[50000], [-1], ["10000"], [undefined], [60000]])(
    "OF1: a discount of %s counts as none",
    (discount_paise) => {
      expect(detail({ ...offer, discount_paise })).toMatchObject({
        discountPaise: 0,
        toPayPaise: 50000,
        offer: null,
      });
    },
  );
});

import { describe, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";
import { BOOKING_BLOCKS, parseDoctorBookingState } from "./booking-state";

/** BP0a B10.2: the admin "Can patients book this doctor?" panel. Synthetic data only. */
describe("parseDoctorBookingState", () => {
  const base = { global_open: true, booking_enabled: true, doctor_reasons: [], mode: "both" };
  it("reads places and keeps the first block", () => {
    const s = parseDoctorBookingState({
      ...base,
      places: [
        {
          clinic_reference: "CLN-TEST01",
          clinic_name: "Test Clinic",
          bookable: true,
          first_block: null,
          fee_paise: 60000,
          clinic_reasons: [],
        },
        {
          clinic_reference: "CLN-TEST02",
          clinic_name: "Other Clinic",
          bookable: false,
          first_block: "no_fee",
          fee_paise: null,
          clinic_reasons: [],
        },
      ],
    });
    expect(s?.places.map((p) => [p.clinicReference, p.bookable, p.firstBlock])).toEqual([
      ["CLN-TEST01", true, null],
      ["CLN-TEST02", false, "no_fee"],
    ]);
  });
  it("fails closed: bookable with a block, or an unknown block, is not bookable", () => {
    const s = parseDoctorBookingState({
      ...base,
      places: [{ clinic_reference: "CLN-TEST03", bookable: true, first_block: "global_closed" }],
    });
    expect(s?.places[0]?.bookable).toBe(false);
    expect(parseDoctorBookingState({ ...base, mode: "weird" })?.mode).toBe("both");
    expect(parseDoctorBookingState({ booking_enabled: true })).toBeNull();
    expect(parseDoctorBookingState(null)).toBeNull();
  });
  it("every block has a message", () => {
    const blocks = en.doctors.detail.booking.block as Record<string, string>;
    for (const b of BOOKING_BLOCKS) expect(blocks[b], b).toBeTruthy();
  });
});

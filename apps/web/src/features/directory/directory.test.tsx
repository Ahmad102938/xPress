import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { directoryPlacesSchema } from "@acurexpress/db/directory";
import { renderWithIntl } from "@/test/render";
import { ListingCard } from "./components/listing-card";
import { distanceKm, formatDistance } from "./distance";
import {
  profileHref,
  addressText,
  directionsUrl,
  formatPhone,
  parseCursor,
  parseListParams,
  telHref,
} from "./links";

/** L1 directory helpers and cards (docs/specs/listing-l1-public-directory.md §3, §6). Synthetic data. */
describe("profileHref", () => {
  it("links only a reference of the right shape", () => {
    expect(profileHref("doctor", "DOC-AWTW7Z")).toBe("/doctors/DOC-AWTW7Z");
    expect(profileHref("clinic", "CLN-PZR4GN")).toBe("/clinics/CLN-PZR4GN");
    expect(profileHref("clinic", "DOC-AWTW7Z")).toBeNull();
    expect(profileHref("doctor", "sample-doctor-1")).toBeNull();
    expect(profileHref("doctor", "")).toBeNull();
    expect(profileHref("clinic", undefined)).toBeNull();
  });
});

describe("links", () => {
  it("builds directions by pin, else by address, else none", () => {
    expect(directionsUrl({ lat: 23.25991, lng: 77.41262 })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=23.259910,77.412620",
    );
    expect(directionsUrl({ address: "12 Test Street, Bhopal & Co" })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=12%20Test%20Street%2C%20Bhopal%20%26%20Co",
    );
    expect(directionsUrl({ address: "  " })).toBeNull();
  });
  it("only Indian mobiles become tel: links", () => {
    expect(telHref("+919800000001")).toBe("tel:+919800000001");
    expect(telHref("12345")).toBeNull();
    expect(formatPhone("+919800000001")).toBe("+91 98000 00001");
    expect(
      addressText({ line1: "12 Test Street", landmark: " ", city: "Bhopal", pincode: "462001" }),
    ).toBe("12 Test Street, Bhopal, 462001");
  });
  it("reads the place box as a PIN or a city, and drops bad values", () => {
    expect(parseListParams({ place: "462001" })).toMatchObject({ pin: "462001", city: null });
    expect(parseListParams({ place: "Bhopal" })).toMatchObject({ pin: null, city: "Bhopal" });
    expect(parseListParams({ pin: "062001", q: "a", open: "1" })).toMatchObject({
      pin: null,
      q: null,
      open: true,
    });
  });
  it("accepts only a well-formed cursor", () => {
    expect(parseCursor('{"rank":1,"name":"test","ref":"SHP-ABCDEF"}')).toEqual({
      rank: 1,
      name: "test",
      ref: "SHP-ABCDEF",
    });
    expect(parseCursor('{"rank":5,"name":"x","ref":"SHP-ABCDEF"}')).toBeNull();
    expect(parseCursor("not json")).toBeNull();
    expect(parseCursor(null)).toBeNull();
  });
});

describe("distance (computed on the device only)", () => {
  it("measures and formats", () => {
    const km = distanceKm({ lat: 23.2599, lng: 77.4126 }, { lat: 23.2332, lng: 77.4343 });
    expect(km).toBeGreaterThan(3);
    expect(km).toBeLessThan(4);
    expect(formatDistance(km)).toMatch(/^3\.\d km$/);
    expect(formatDistance(0.42)).toBe("400 m");
    expect(formatDistance(23.6)).toBe("24 km");
  });
});

describe("listing cards invent nothing", () => {
  it("a doctor: Registered label, no phone, no fee, no Book button, no Verified badge", () => {
    renderWithIntl(
      <ListingCard
        row={{
          reference: "DOC-ABCDEF",
          type: "doctor",
          name: "Dr Test Person",
          speciality: "Dermatology",
          online_only: true,
          badge: "registered",
        }}
      />,
    );
    expect(screen.getByText("Online consultation")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /book/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/fee|₹|verified/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /call/i })).not.toBeInTheDocument();
  });
  it("a shop: open state in text, call and directions by address without a pin", () => {
    renderWithIntl(
      <ListingCard
        row={{
          reference: "SHP-ABCDEF",
          type: "shop",
          name: "Test Medicals",
          city: "Bhopal",
          pincode: "462001",
          phone: "+919800000001",
          open_now: false,
          has_hours: true,
        }}
      />,
    );
    expect(screen.getByText("Closed now")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Call Test Medicals" })).toHaveAttribute(
      "href",
      "tel:+919800000001",
    );
    expect(
      screen.getByRole("link", { name: "Directions by address: Test Medicals" }),
    ).toHaveTextContent("Directions by address");
  });
});

describe("shop logos on the patient site (S-UI1c)", async () => {
  const { directoryRowSchema } = await import("@acurexpress/db/directory");
  const shop = {
    reference: "SHP-ABC234",
    type: "shop" as const,
    name: "Test Medicals",
    open_now: true,
    has_hours: true,
  };
  it("a shop row with a logo key parses; a bad key does not", () => {
    expect(directoryRowSchema.safeParse({ ...shop, logo: "0a1b2c3d" }).success).toBe(true);
    expect(directoryRowSchema.safeParse({ ...shop, logo: "../etc" }).success).toBe(false);
    expect(directoryRowSchema.safeParse(shop).success).toBe(true);
  });
  it("the shop card shows its approved logo from our own route", () => {
    const { container } = renderWithIntl(<ListingCard row={{ ...shop, logo: "0a1b2c3d" }} />);
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/api/directory/logo/SHP-ABC234?v=0a1b2c3d",
    );
  });
  it("no logo key: no image", () => {
    const { container } = renderWithIntl(<ListingCard row={shop} />);
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("clinic hours and profile in the directory payload (C2b-1)", async () => {
  const { directoryEntrySchema, directoryRowSchema } = await import("@acurexpress/db/directory");
  const base = { reference: "CLN-ABC234", type: "clinic", name: "Test Clinic" };
  it("an old clinic payload (no hours keys) still parses", () => {
    expect(directoryRowSchema.safeParse(base).success).toBe(true);
    expect(directoryEntrySchema.safeParse({ ...base, address: {} }).success).toBe(true);
  });
  it("a clinic with hours and profile parses", () => {
    const parsed = directoryEntrySchema.parse({
      ...base,
      address: {},
      open_now: true,
      has_hours: true,
      hours: { "1": [["09:00", "13:00"]] },
      special_days: [],
      description: "Family clinic.",
      facilities: ["parking"],
    });
    expect(parsed.type === "clinic" && parsed.has_hours).toBe(true);
  });
});

describe("doctor verification in the directory payload (C3b-1)", async () => {
  const { directoryRowSchema } = await import("@acurexpress/db/directory");
  const doctor = {
    reference: "DOC-ABC234",
    type: "doctor",
    name: "Dr Test",
    online_only: true,
    badge: "registered",
  };
  it("a doctor without verification parses (Registered)", () => {
    const row = directoryRowSchema.parse(doctor);
    expect(row.type === "doctor" && row.verification).toBeFalsy();
  });
  it("a verified doctor keeps the legacy badge key and adds verification", () => {
    const row = directoryRowSchema.parse({
      ...doctor,
      verification: {
        checked: ["registration_certificate", "future_check"],
        valid_until: "2027-12-01",
      },
    });
    expect(row.type === "doctor" && row.verification?.valid_until).toBe("2027-12-01");
  });
});

describe("C6 places payload", () => {
  it("parses a clinic roster with and without optional fields", () => {
    const parsed = directoryPlacesSchema.safeParse({
      type: "clinic",
      total: 2,
      doctors: [
        {
          reference: "DOC-ABCDEF",
          name: "Dr Sample One",
          speciality: "ENT",
          verified: true,
          fee_paise: 50000,
          week: { "1": [["10:00", "12:00"]] },
          future_key: "ignored",
        },
        { reference: "DOC-BCDEFG", name: "Dr Sample Two" },
      ],
    });
    expect(parsed.success).toBe(true);
  });
  it("parses a doctor's places with a closure and no online block", () => {
    const parsed = directoryPlacesSchema.safeParse({
      type: "doctor",
      clinics: [
        { reference: "CLN-ABCDEF", name: "Sample Clinic", closure: { starts_on: "2026-12-12" } },
      ],
    });
    expect(parsed.success).toBe(true);
  });
  it("refuses a wrong reference prefix", () => {
    expect(
      directoryPlacesSchema.safeParse({
        type: "clinic",
        doctors: [{ reference: "CLN-ABCDEF", name: "X" }],
      }).success,
    ).toBe(false);
  });
});

describe("WeekHours (BP0a B9.1)", () => {
  it("lists Monday to Sunday in one column, closed days labelled", async () => {
    const { WeekHours } = await import("./components/week-hours");
    const { container } = renderWithIntl(
      <WeekHours
        hours={{
          "1": [["09:00", "13:00"]],
          "3": [
            ["10:00", "12:00"],
            ["17:00", "20:00"],
          ],
        }}
      />,
    );
    const rows = [...container.querySelectorAll("dl > div")].map(
      (r) => r.querySelector("dt")?.textContent,
    );
    expect(rows).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]);
    expect(container.querySelector("dl")?.className).not.toContain("grid-cols");
    expect(screen.getByText("10:00-12:00, 17:00-20:00")).toBeInTheDocument();
    expect(screen.getAllByText("Closed")).toHaveLength(5);
  });
});

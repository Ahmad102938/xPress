import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/render";
import { ListingCard } from "./components/listing-card";
import { distanceKm, formatDistance } from "./distance";
import {
  addressText,
  directionsUrl,
  formatPhone,
  parseCursor,
  parseListParams,
  telHref,
} from "./links";

/** L1 directory helpers and cards (docs/specs/listing-l1-public-directory.md §3, §6). Synthetic data. */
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
    expect(screen.getByRole("link", { name: "Directions to Test Medicals" })).toHaveTextContent(
      "Directions by address",
    );
  });
});

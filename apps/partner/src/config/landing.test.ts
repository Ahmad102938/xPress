import { describe, expect, it } from "vitest";
import {
  PARTNER_DASHBOARD_CARDS,
  PARTNER_DOC_TYPES,
  PARTNER_ERROR,
  PARTNER_SECTION_KEYS,
  PARTNER_TYPES,
  TYPE_DETAILS_KEYS,
} from "@acurexpress/core";
import en from "@/i18n/messages/en.json";
import hi from "@/i18n/messages/hi.json";
import { LANDING_SECTIONS, signupHrefFor } from "./landing";

type Tree = { [key: string]: string | Tree };
const strings = (tree: Tree): string[] =>
  Object.values(tree).flatMap((value) => (typeof value === "string" ? [value] : strings(value)));

/** docs/specs/partner-t5-screens.md §10: no promises the platform can't stand behind. */
const FORBIDDEN = [
  /guaranteed/i,
  /100\s*%/,
  /assured income/i,
  /earn\s*₹/i,
  /\bISO\b/,
  /\bNABH\b/,
  /certified by/i,
  /number[- ]one/i,
  /\bbest\b/i,
  /lakh patients/i,
  /discount/i,
];

describe("landing copy", () => {
  const copy = [
    ...strings(en.landing as unknown as Tree),
    ...strings(hi.landing as unknown as Tree),
    ...strings(en.metadata as unknown as Tree),
    JSON.stringify(LANDING_SECTIONS),
  ];
  it.each(FORBIDDEN.map((pattern) => [pattern.source, pattern]))(
    "never contains %s",
    (_name, pattern) => {
      for (const text of copy) expect(text).not.toMatch(pattern);
    },
  );

  it("states no percentages, fees or earnings figures", () => {
    for (const text of copy) expect(text).not.toMatch(/\d+\s*%|₹\s*\d|\bper cent\b/i);
  });

  it("links each partner type to sign-up with the type carried in next (T5-8)", () => {
    expect(signupHrefFor("clinic")).toBe("/signup?next=%2Fonboarding%2Fstart%3Ftype%3Dclinic");
    expect(LANDING_SECTIONS.who.map((w) => w.type)).toEqual([...PARTNER_TYPES]);
  });
});

describe("label completeness (§12)", () => {
  for (const [name, messages] of [
    ["en", en],
    ["hi", hi],
  ] as const) {
    it(`${name}: every doc type, partner type, section, error and type field has a label`, () => {
      for (const key of Object.keys(PARTNER_DOC_TYPES))
        expect(messages.documents.types).toHaveProperty(key);
      for (const key of PARTNER_TYPES) expect(messages.partnerTypes).toHaveProperty(key);
      for (const key of PARTNER_SECTION_KEYS)
        expect(messages.review.sectionNames).toHaveProperty(key);
      for (const key of PARTNER_ERROR.filter(
        (k) =>
          k !== "not_reviewer" &&
          k !== "own_application" &&
          k !== "invalid_transition" &&
          k !== "reason_required" &&
          k !== "items_required" &&
          k !== "items_not_allowed" &&
          k !== "invalid_item" &&
          k !== "not_supported" &&
          k !== "identity_not_confirmed" &&
          // P1 staff-only keys: the partner app never receives them (shop-partner-p1 §8.9).
          k !== "own_record" &&
          k !== "stale_request",
      )) {
        expect(messages.errors).toHaveProperty(key);
      }
      for (const key of PARTNER_DASHBOARD_CARDS)
        expect(messages.dashboard.cards).toHaveProperty(key);
      for (const key of PARTNER_TYPES) expect(messages.dashboard.title).toHaveProperty(key);
      const details = messages.onboarding.details as Record<string, unknown>;
      for (const type of PARTNER_TYPES) {
        for (const key of TYPE_DETAILS_KEYS[type].allowed) {
          if (key === "applicant_is_owner") expect(details).toHaveProperty("not_owner");
          else expect(details).toHaveProperty(key);
        }
      }
    });
  }
});

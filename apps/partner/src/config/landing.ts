import type { PartnerType } from "@acurexpress/core";

/**
 * Landing page structure (docs/specs/partner-t5-screens.md §10). Copy lives in the messages under
 * `landing.*`; this file only lists which keys appear where, so no claim is written in JSX.
 * The forbidden-words test reads the messages and this file.
 */
export const LANDING_SECTIONS = {
  who: [
    { type: "shop", key: "shop" },
    { type: "clinic", key: "clinic" },
    { type: "independent_doctor", key: "doctor" },
  ] satisfies Array<{ type: PartnerType; key: "shop" | "clinic" | "doctor" }>,
  how: ["s1", "s2", "s3", "s4"] as const,
  /** Documents per partner type (messages `landing.need.items.*`). */
  need: {
    shop: ["idProof", "drugLicence", "shopRegistration", "logo", "shopPhoto"],
    clinic: ["idProof", "clinicCertificate", "logo"],
    doctor: ["idProof", "medicalRegistration", "qualification", "logo"],
  } as const,
  get: ["appointments", "orders", "dashboard", "statements"] as const,
  faq: [
    { q: "q1", a: "a1" },
    { q: "q2", a: "a2" },
    { q: "q3", a: "a3" },
    { q: "q4", a: "a4" },
  ] as const,
} as const;

/** The /signup link that carries the partner type through to /onboarding/start (T5-8). */
export function signupHrefFor(type: PartnerType): string {
  return `/signup?next=${encodeURIComponent(`/onboarding/start?type=${type}`)}`;
}

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  STAFF_PERMISSIONS,
  STAFF_ROLE_KEYS,
  partnerPermission,
  partnerTypeFromSlug,
  partnerTypeSlug,
} from "./staff";

/** DP4 added a permission after the seed. */
const reviews = readFileSync(
  fileURLToPath(
    new URL("../../../supabase/migrations/20261231090100_dp4b_doctor_reviews.sql", import.meta.url),
  ),
  "utf8",
);
/** OF1 added one more. */
const offers = readFileSync(
  fileURLToPath(
    new URL("../../../supabase/migrations/20261231110000_of1a_offers.sql", import.meta.url),
  ),
  "utf8",
);
const seed = readFileSync(
  fileURLToPath(
    new URL("../../../supabase/migrations/20261127090600_staff_core.sql", import.meta.url),
  ),
  "utf8",
);

function section(start: string, sql = seed): string {
  const from = sql.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  return sql.slice(from, sql.indexOf(";", from));
}

describe("staff constants mirror the M1 seed", () => {
  it("permissions match exactly, in order (both directions)", () => {
    const insert = "insert into public.staff_permissions";
    const block = section(insert) + section(insert, reviews) + section(insert, offers);
    const keys = [...block.matchAll(/\('([a-z_.]+)',/g)].map((m) => m[1]);
    expect(keys).toEqual([...STAFF_PERMISSIONS]);
  });

  it("every role key the code uses exists in the seed", () => {
    const block = section("insert into public.staff_roles");
    const keys = new Set([...block.matchAll(/\('([a-z_]+)',/g)].map((m) => m[1]));
    for (const key of STAFF_ROLE_KEYS) expect(keys.has(key)).toBe(true);
  });

  it("maps independent_doctor to the doctor permission", () => {
    expect(partnerTypeSlug("independent_doctor")).toBe("doctor");
    expect(partnerPermission("independent_doctor", "decide")).toBe("partner.doctor.decide");
    expect(partnerPermission("shop", "read")).toBe("partner.shop.read");
  });
});

describe("partnerTypeFromSlug (A2 §9.1)", () => {
  it.each([
    ["shop", "shop"],
    ["clinic", "clinic"],
    ["doctor", "independent_doctor"],
  ])("%s -> %s", (slug, type) => {
    expect(partnerTypeFromSlug(slug)).toBe(type);
  });
  it.each(["independent_doctor", "", "Shop", "pharmacy"])("unknown slug %j -> null", (slug) => {
    expect(partnerTypeFromSlug(slug)).toBeNull();
  });
});

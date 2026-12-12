import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";
import {
  activeItem,
  bottomItems,
  moreItems,
  NAV,
  SHARED_SEGMENTS,
  UTILITY_SEGMENTS,
  workspaceSegment,
} from "./nav";
import { WORKSPACE_TYPES } from "./types";

const ROOT = join(__dirname, "..", "app", "[locale]", "(portal)", "w", "[workspaceId]");

function routeSegments(dir = ROOT): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name.startsWith("[...") ? [] : routeSegments(path);
    if (name !== "page.tsx") return [];
    return [relative(ROOT, dir).split(sep).join("/")];
  });
}

describe("portal nav config (spec §8)", () => {
  const routes = routeSegments().filter((s) => s !== ""); // "" is the bare redirect page
  const configured = new Set([
    ...WORKSPACE_TYPES.flatMap((t) => NAV[t].items.map((i) => i.segment)),
    ...UTILITY_SEGMENTS,
  ]);

  it("every config item maps to an existing route file", () => {
    for (const segment of configured) expect(routes, segment).toContain(segment);
  });

  it("every route file is reachable from the config", () => {
    for (const route of routes) expect([...configured], route).toContain(route);
  });

  it.each(WORKSPACE_TYPES)("%s: bottom nav has four items plus More (five)", (type) => {
    expect(bottomItems(type)).toHaveLength(4);
    expect(bottomItems(type).length + 1).toBe(5);
    expect(new Set(NAV[type].bottom).size).toBe(4);
  });

  it.each(WORKSPACE_TYPES)("%s: bottom + more cover every item exactly once", (type) => {
    const keys = [...bottomItems(type), ...moreItems(type)].map((i) => i.key).sort();
    expect(keys).toEqual(NAV[type].items.map((i) => i.key).sort());
  });

  it.each(WORKSPACE_TYPES)("%s: never shows another type's items", (type) => {
    for (const item of NAV[type].items) {
      const own = item.segment === type || item.segment.startsWith(`${type}/`);
      expect(own || SHARED_SEGMENTS.includes(item.segment), item.segment).toBe(true);
    }
  });

  it.each(WORKSPACE_TYPES)("%s: exactly one active item per route", (type) => {
    for (const item of NAV[type].items) {
      const matches = NAV[type].items.filter((i) => activeItem(type, item.segment)?.key === i.key);
      expect(matches.map((m) => m.key)).toEqual([item.key]);
    }
    expect(activeItem(type, "notifications")).toBeNull();
  });

  it("matches the brief's item lists", () => {
    expect(NAV.shop.items.map((i) => i.key)).toEqual([
      "dashboard",
      "shopProfile",
      "shopHours",
      "shopServices",
      "shopRequests",
      "earnings",
      "documents",
      "settings",
      "help",
    ]);
    expect(NAV.clinic.items.map((i) => i.key)).toEqual([
      "dashboard",
      "clinicProfile",
      "clinicTeam",
      "clinicDoctors",
      "clinicSchedule",
      "clinicAppointments",
      "clinicServices",
      "earnings",
      "documents",
      "settings",
      "help",
    ]);
    expect(NAV.doctor.items.map((i) => i.key)).toEqual([
      "dashboard",
      "doctorProfile",
      "doctorAvailability",
      "doctorConsultations",
      "doctorFees",
      "doctorClinics",
      "earnings",
      "documents",
      "settings",
      "help",
    ]);
    expect(NAV.shop.bottom).toEqual(["dashboard", "shopRequests", "shopProfile", "earnings"]);
    expect(NAV.clinic.bottom).toEqual([
      "dashboard",
      "clinicAppointments",
      "clinicDoctors",
      "earnings",
    ]);
    expect(NAV.doctor.bottom).toEqual([
      "dashboard",
      "doctorConsultations",
      "doctorAvailability",
      "earnings",
    ]);
  });

  it("has no Stock information item (D4) and no requiredCapability in Seed 1 (D3)", () => {
    for (const type of WORKSPACE_TYPES) {
      for (const item of NAV[type].items) {
        expect(item.segment).not.toMatch(/stock/);
        expect(item.requiredCapability).toBeUndefined();
      }
    }
  });

  it("every item has a label and every bottom item a short label", () => {
    for (const type of WORKSPACE_TYPES) {
      for (const item of NAV[type].items) expect(en.portal.nav[item.key]).toBeTruthy();
      for (const key of NAV[type].bottom) expect(en.portal.navShort[key]).toBeTruthy();
    }
  });

  it("parses workspace paths", () => {
    expect(workspaceSegment("/w/abc/shop/profile")).toEqual({ id: "abc", segment: "shop/profile" });
    expect(workspaceSegment("/w/abc")).toEqual({ id: "abc", segment: "" });
    expect(workspaceSegment("/workspaces")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  completenessOf,
  seedToWeek,
  toChecklist,
  toDocumentRow,
  toDocuments,
  toHours,
  toLicenceRows,
  toNotification,
  toShellSummary,
  toShopDashboard,
  toShopProfile,
  weekToSeed,
  type DashboardRaw,
  type HoursRaw,
  type ProfileRaw,
} from "./translate-shop";

/** Every row of docs/specs/shop-partner-p1.md §14.1 (synthetic values only). */
const t = (key: string, values?: Record<string, string>) =>
  `${key}${
    values
      ? `|${Object.entries(values)
          .map(([k, v]) => `${k}=${v}`)
          .join(",")}`
      : ""
  }`;

const licence = (over: Partial<ProfileRaw["licences"][number]> = {}) => ({
  kind: "drug_licence" as const,
  number: "TEST-DL-1",
  issuing_authority: "Test Authority",
  issued_on: null,
  expires_on: "2027-12-31",
  status: "valid" as const,
  last_verified_on: null,
  has_file: true,
  file_state: "uploaded",
  ...over,
});

const dash = (over: Partial<DashboardRaw> = {}): DashboardRaw => ({
  effective_state: "draft",
  state_reason: null,
  verified_on: null,
  submitted_at: null,
  checklist: [
    { key: "shop_profile", done: true, required: true },
    { key: "address", done: true, required: true },
    { key: "hours", done: false, required: true },
    { key: "documents", done: true, required: true },
    { key: "photo", done: false, required: false },
  ],
  can_submit: false,
  today: {
    is_open: true,
    source: "weekly",
    intervals: [
      ["09:00", "13:00"],
      ["14:00", "21:00"],
    ],
    closure: null,
  },
  licences: [licence()],
  notifications: [],
  ...over,
});

const profile = (over: Partial<ProfileRaw> = {}): ProfileRaw => ({
  effective_state: "approved",
  state_reason: null,
  verified_on: "2026-12-08",
  reference: "SHP-ABCD23",
  display_name: "Test Shop",
  description: null,
  primary_phone: "+919800000001",
  alternate_phone: null,
  business_email: null,
  logo: { file_id: "f", state: "uploaded" },
  address: {
    address_line1: "12 Test Street",
    address_line2: "Test Nagar",
    landmark: "Near Test Park",
    city: "Bhopal",
    state_code: "MP",
    pincode: "462001",
  },
  licences: [licence(), licence({ kind: "shop_registration", number: null, expires_on: null })],
  changes: [
    {
      kind: "display_name",
      open: {
        id: "r1",
        proposed: { display_name: "New" },
        created_at: "2026-12-08T00:00:00Z",
        file: null,
      },
      last_decided: null,
    },
  ],
  gstin_last4: "1Z8",
  agreement: { version: "2026-11", signed_on: "2026-11-30" },
  limits: { max_pending_changes: 5 },
  ...over,
});

describe("checklist and shell", () => {
  it("camel-cases keys, maps done and required, and links each step", () => {
    expect(toChecklist(dash().checklist)).toEqual([
      { key: "shopProfile", state: "done", required: true, href: "shop/profile#basic" },
      { key: "address", state: "done", required: true, href: "shop/profile#address" },
      { key: "hours", state: "needs_setup", required: true, href: "shop/hours" },
      { key: "documents", state: "done", required: true, href: "documents" },
      { key: "photo", state: "needs_setup", required: false, href: "shop/profile#basic" },
    ]);
  });
  it("counts only required steps for completeness", () => {
    expect(completenessOf(dash().checklist)).toBe(75);
  });
  it("shell: unread as is; listing null and zero counts (L1, L3)", () => {
    expect(toShellSummary(4)).toEqual({
      counts: { newRequests: 0, pendingDoctors: 0, consultationsToday: 0, appointmentUpdates: 0 },
      unreadNotifications: 4,
      listing: null,
    });
  });
});

describe("licences and documents", () => {
  it.each([
    [licence(), "pending_review"],
    [licence({ last_verified_on: "2026-12-01" }), "verified"],
    [licence({ status: "due_soon" }), "due_soon"],
    [licence({ status: "expired" }), "expired"],
    // P3: HCQ asked for a renewed copy, whatever the dates say
    [licence({ needs_update: true, last_verified_on: "2026-12-01" }), "needs_update"],
    [licence({ needs_update: false, last_verified_on: "2026-12-01" }), "verified"],
  ])("status %#", (raw, expected) => {
    expect(toDocumentRow(raw).status).toBe(expected);
  });
  it("P3: carries HCQ's reason to the document and licence rows", () => {
    const raw = licence({ needs_update: true, rejection_reason: "The copy is blurred." });
    expect(toDocumentRow(raw).reason).toBe("The copy is blurred.");
    expect(toLicenceRows([raw], null)[0]).toMatchObject({
      status: "needs_update",
      reason: "The copy is blurred.",
    });
    expect(toDocumentRow(licence()).reason).toBeUndefined();
  });
  it("adds one masked, read-only GSTIN row (D7)", () => {
    const rows = toLicenceRows([licence()], "1Z8");
    expect(rows.at(-1)).toEqual({
      kind: "gstin",
      number: "•••• 1Z8",
      status: "verified",
      lastVerifiedOn: null,
      expiresOn: null,
    });
    expect(toLicenceRows([licence()], null)).toHaveLength(1);
  });
  it("renewal due is the earliest due-soon or expired licence; agreement from the consent", () => {
    const vm = toDocuments(
      profile({
        licences: [
          licence({ status: "due_soon", expires_on: "2027-02-01" }),
          licence({ kind: "shop_registration", status: "expired", expires_on: "2026-12-01" }),
        ],
      }),
    );
    expect(vm.renewalDue).toEqual({ kind: "shop_registration", on: "2026-12-01" });
    expect(vm.agreement).toEqual({ version: "2026-11", signedOn: "2026-11-30" });
    expect(vm.gstinLast4).toBe("1Z8");
  });
});

describe("dashboard", () => {
  it("today: first open and last close; closure source; L3 empty", () => {
    const vm = toShopDashboard(dash(), "Test Shop", t);
    expect(vm.today).toEqual({ open: true, from: "09:00", to: "21:00", temporarilyClosed: false });
    expect(vm.kpis).toEqual([]);
    expect(vm.recentRequests).toEqual([]);
    expect(vm.earnings).toBeNull();
    expect(vm.listing).toBe("not_visible");
    expect(vm.profile).toEqual({
      state: "draft",
      reason: null,
      verifiedOn: null,
      canSubmit: false,
      escalated: false,
      directory: null,
    });
  });
  it("L1: carries whether the shop is in the patient directory and on its map", () => {
    const vm = toShopDashboard(
      dash({ effective_state: "approved", listing: { listed: true, on_map: false } }),
      "S",
      t,
    );
    expect(vm.profile?.directory).toEqual({ listed: true, onMap: false });
  });
  it("P2: carries the escalation flag, never a reason", () => {
    const vm = toShopDashboard(dash({ effective_state: "in_review", escalated: true }), "S", t);
    expect(vm.profile?.escalated).toBe(true);
    const p = toShopProfile(
      profile({
        changes: [
          {
            kind: "display_name",
            open: {
              id: "r1",
              proposed: { display_name: "New" },
              created_at: "2026-12-08T00:00:00Z",
              file: null,
              escalated: true,
            },
            last_decided: null,
          },
        ],
      }),
      (c) => c,
      80,
    );
    expect(p.real?.changes[0]?.open?.escalated).toBe(true);
    expect(JSON.stringify(p.real?.changes)).not.toMatch(/escalation_reason/);
  });
  it("a temporary closure shows closed with no hours", () => {
    const vm = toShopDashboard(
      dash({
        today: { is_open: false, source: "temporary_closure", intervals: [], closure: null },
      }),
      "S",
      t,
    );
    expect(vm.today).toEqual({ open: false, from: null, to: null, temporarilyClosed: true });
  });
  it("never renders a suspended record (fails closed)", () => {
    expect(() => toShopDashboard(dash({ effective_state: "suspended" }), "S", t)).toThrow();
  });
});

describe("notifications", () => {
  const now = new Date("2026-12-08T06:00:00Z");
  it("maps kinds, i18n title and body with {shop} and {field}, unread and today", () => {
    const n = toNotification(
      {
        id: "n1",
        kind: "change_rejected",
        params: { change_kind: "address" },
        read_at: null,
        created_at: "2026-12-08T05:00:00Z",
      },
      "Test Shop",
      t,
      now,
    );
    expect(n).toEqual({
      id: "n1",
      kind: "profile",
      title:
        "portal.notifications.kinds.change_rejected.title|shop=Test Shop,field=portal.shop.changes.kinds.address",
      body: "portal.notifications.kinds.change_rejected.body|shop=Test Shop,field=portal.shop.changes.kinds.address",
      at: "2026-12-08T05:00:00Z",
      unread: true,
      today: true,
    });
  });
  it("the computed licence item has id licence_due and is always unread", () => {
    const n = toNotification(
      {
        id: null,
        kind: "licence_due",
        params: {},
        read_at: null,
        created_at: "2026-12-01T00:00:00Z",
      },
      "S",
      t,
      now,
    );
    expect(n).toMatchObject({ id: "licence_due", kind: "licence", unread: true, today: false });
  });
  it("P3: licence decisions are licence notices with the licence name", () => {
    const n = toNotification(
      {
        id: "n2",
        kind: "licence_rejected",
        params: { change_kind: "drug_licence" },
        read_at: null,
        created_at: "2026-12-08T05:00:00Z",
      },
      "Test Shop",
      t,
      now,
    );
    expect(n).toMatchObject({
      kind: "licence",
      title:
        "portal.notifications.kinds.licence_rejected.title|shop=Test Shop,field=portal.shop.changes.kinds.drug_licence",
    });
  });
});

describe("profile", () => {
  it("maps values, locality, state name, photo and the real block", () => {
    const vm = toShopProfile(profile(), (code) => (code === "MP" ? "Madhya Pradesh" : code), 80);
    expect(vm).toMatchObject({
      name: "Test Shop",
      description: "",
      hasPhoto: true,
      primaryPhone: "+919800000001",
      primaryPhoneVerified: false,
      alternatePhone: "",
      email: "",
      address: {
        street: "12 Test Street",
        locality: "Test Nagar, Near Test Park",
        city: "Bhopal",
        state: "Madhya Pradesh",
        pincode: "462001",
      },
      gstinRequired: false,
      completeness: 80,
    });
    expect(vm.real?.reference).toBe("SHP-ABCD23");
    expect(vm.real?.profile.verifiedOn).toBe("2026-12-08");
    expect(vm.real?.changes[0]?.open?.id).toBe("r1");
    expect(vm.real?.limits.maxPendingChanges).toBe(5);
  });
});

describe("hours, both ways", () => {
  const week = {
    "1": [
      ["09:00", "13:00"],
      ["14:00", "21:00"],
    ],
    "2": [["09:00", "21:00"]],
    "3": [],
    "4": [
      ["10:00", "12:00"],
      ["13:00", "15:00"],
      ["16:00", "24:00"],
    ],
    "5": [["09:00", "21:00"]],
    "6": [["10:00", "18:00"]],
    "7": [],
  } as Record<string, [string, string][]>;
  it("ISO day i + 1 ↔ day i; breaks are the gaps; 24:00 kept", () => {
    const seed = weekToSeed(week);
    expect(seed[0]).toEqual({
      day: 0,
      open: true,
      from: "09:00",
      to: "21:00",
      breaks: [{ from: "13:00", to: "14:00" }],
    });
    expect(seed[2]).toMatchObject({ day: 2, open: false, breaks: [] });
    expect(seed[3]).toMatchObject({
      to: "24:00",
      breaks: [
        { from: "12:00", to: "13:00" },
        { from: "15:00", to: "16:00" },
      ],
    });
    expect(seedToWeek(seed)).toEqual(week);
  });
  it("breaks are sorted before they become intervals", () => {
    const seed = weekToSeed(week);
    seed[3] = { ...seed[3]!, breaks: [...seed[3]!.breaks].reverse() };
    expect(seedToWeek(seed)["4"]).toEqual(week["4"]);
  });
  it("no hours yet → every day closed", () => {
    expect(weekToSeed(null).every((d) => !d.open)).toBe(true);
  });
  it("special days, closure (open-ended) and limits", () => {
    const raw: HoursRaw = {
      effective_state: "draft",
      week: null,
      special_days: [
        { id: "s1", on_date: "2026-12-25", label: "Holiday", closed: true, intervals: [] },
        {
          id: "s2",
          on_date: "2026-12-31",
          label: "Fair",
          closed: false,
          intervals: [["10:00", "14:00"]],
        },
      ],
      closure: { id: "c1", starts_on: "2026-12-10", ends_on: null, note: null },
      open_now: { is_open: false, source: "temporary_closure" },
      limits: { max_intervals_per_day: 3, max_special_days: 60, horizon_days: 365 },
    };
    const vm = toHours(raw);
    expect(vm.specialDays).toEqual([
      { id: "s1", date: "2026-12-25", note: "Holiday", closed: true, from: null, to: null },
      { id: "s2", date: "2026-12-31", note: "Fair", closed: false, from: "10:00", to: "14:00" },
    ]);
    expect(vm.temporarilyClosed).toEqual({ on: true, from: "2026-12-10", to: null, note: "" });
    expect(vm.limits).toEqual({ maxIntervalsPerDay: 3, maxSpecialDays: 60, horizonDays: 365 });
  });
});

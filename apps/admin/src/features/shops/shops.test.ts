import { describe, expect, it } from "vitest";
import { showsShopsTabs } from "./components/shops-tabs";
import { worstLicence } from "./components/shop-header";
import { parseChangeKind, parseChangeStatus, parseShopSearch, parseShopView } from "./data";
import { profileDecisionsFor, reasonOk, reasonRequired } from "./decisions";
import { SHOP_ERROR_KEYS, toShopError } from "./errors";
import { formatDay, intervalsText, valuesText } from "./format";
import { shopFixture } from "./detail.fixture";
import {
  parseChangeListPage,
  parseCursor,
  parseHistoryPage,
  parseShopDetail,
  parseShopListPage,
} from "./schema";

describe("shops schema (strict, §8.6)", () => {
  it("parses a full admin_shop_get payload", () => {
    expect(parseShopDetail(shopFixture)?.reference).toBe("SHP-ABCD23");
  });
  it.each(["owner_user_id", "pan", "gstin"])("refuses a payload with %s", (key) => {
    expect(parseShopDetail({ ...shopFixture, [key]: "x" })).toBeNull();
  });
  it("parses list pages with either cursor shape", () => {
    const row = {
      id: "a",
      reference: "SHP-ABCD23",
      display_name: "Test Shop",
      city: "Bhopal",
      state_code: "MP",
      effective_state: "in_review",
      licence_status: "valid",
      open_changes: 0,
      state_changed_at: "2026-12-08T00:00:00Z",
      verified_on: null,
    };
    expect(
      parseShopListPage({ rows: [row], next: { at: "2026-12-08T00:00:00Z", id: "a" } }),
    ).not.toBeNull();
    expect(parseShopListPage({ rows: [row], next: { on: "2026-12-31", id: "a" } })).not.toBeNull();
    expect(parseShopListPage({ rows: [{ ...row, owner_user_id: "x" }], next: null })).toBeNull();
    expect(parseCursor({ at: "x", id: "y", extra: 1 })).toBeNull();
  });
  it("parses change and history pages", () => {
    expect(parseChangeListPage({ rows: [], next: null })).toEqual({ rows: [], next: null });
    expect(
      parseHistoryPage({
        rows: [
          {
            id: "h",
            action: "shop.created",
            created_at: "2026-12-08T00:00:00Z",
            actor: { kind: "system", name: null },
            metadata: { via: "approval" },
            reason: null,
          },
        ],
        next: null,
      }),
    ).not.toBeNull();
  });
});

describe("shop error keys", () => {
  it("passes known keys through and hides anything else", () => {
    for (const key of SHOP_ERROR_KEYS) expect(toShopError({ message: key })).toBe(key);
    expect(toShopError({ message: "permission denied for table partners" })).toBe("unavailable");
    expect(toShopError(null)).toBe("unavailable");
  });
});

describe("ShopsTabs rule (§13.1)", () => {
  it("shows the tab strip on the shop queue only", () => {
    expect(showsShopsTabs("shop")).toBe(true);
    expect(showsShopsTabs("clinic")).toBe(false);
    expect(showsShopsTabs("doctor")).toBe(false);
  });
});

describe("decision rules (§7.1)", () => {
  it.each([
    ["draft", ["pause"]],
    ["in_review", ["approve", "request_changes", "pause"]],
    ["changes_requested", ["pause"]],
    ["approved", ["reverify", "pause"]],
    ["paused", ["resume"]],
    ["suspended", []],
  ] as const)("%s offers %j", (state, expected) => {
    expect(profileDecisionsFor(state)).toEqual(expected);
  });
  it("needs a reason for everything except approvals", () => {
    expect(reasonRequired("approve")).toBe(false);
    expect(reasonRequired("approve_change")).toBe(false);
    for (const d of ["request_changes", "pause", "resume", "reverify", "reject_change"] as const)
      expect(reasonRequired(d)).toBe(true);
  });
  it("checks reason length against the staff minimum and 500", () => {
    expect(reasonOk("", false, 10)).toBe(true);
    expect(reasonOk("", true, 10)).toBe(false);
    expect(reasonOk("too short", true, 10)).toBe(false);
    expect(reasonOk("long enough reason", true, 10)).toBe(true);
    expect(reasonOk("x".repeat(501), true, 10)).toBe(false);
  });
});

describe("page inputs", () => {
  it("falls back to safe defaults", () => {
    expect(parseShopView("nope")).toBe("in_review");
    expect(parseShopView("licence_due_soon")).toBe("licence_due_soon");
    expect(parseChangeStatus("x")).toBe("pending");
    expect(parseChangeKind("logo")).toBe("logo");
    expect(parseChangeKind("pan")).toBeNull();
  });
  it("accepts searches of 2 to 60 characters", () => {
    expect(parseShopSearch("")).toEqual({ q: null, invalid: false });
    expect(parseShopSearch("a")).toEqual({ q: null, invalid: true });
    expect(parseShopSearch("  SHP-ABCD23 ")).toEqual({ q: "SHP-ABCD23", invalid: false });
    expect(parseShopSearch("x".repeat(61)).invalid).toBe(true);
  });
});

describe("formatting", () => {
  it("formats IST calendar dates without shifting them", () => {
    expect(formatDay("2026-12-31")).toBe("31 Dec 2026");
    expect(formatDay(null)).toBe("");
  });
  it("joins intervals and value sets", () => {
    expect(
      intervalsText([
        ["09:00", "13:00"],
        ["14:00", "24:00"],
      ]),
    ).toBe("09:00–13:00, 14:00–24:00");
    expect(
      valuesText({ number: "TEST-1", issuing_authority: null, expires_on: "2027-01-15" }),
    ).toBe("TEST-1, 15 Jan 2027");
  });
  it("picks the worst licence status", () => {
    expect(worstLicence({ licences: [] })).toBe("valid");
    expect(
      worstLicence({
        licences: [
          { ...shopFixture.licences[0]!, status: "due_soon" },
          { ...shopFixture.licences[0]!, status: "expired" },
        ],
      }),
    ).toBe("expired");
  });
});

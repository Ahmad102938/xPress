import { describe, expect, it } from "vitest";
import {
  parseShopPayload,
  shopChangeInput,
  shopFileStartInput,
  shopHoursInput,
  shopShellSchema,
  shopWorkspaceRowSchema,
} from "./shop";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("P1 shop schemas (docs/specs/shop-partner-p1.md §8.2-§8.3)", () => {
  it("parses owner read payloads and fails closed on a different shape", () => {
    expect(
      parseShopPayload(shopShellSchema, {
        effective_state: "draft",
        display_name: "Test Shop",
        reference: "SHP-ABCD23",
        unread: 0,
      }),
    ).not.toBeNull();
    expect(parseShopPayload(shopShellSchema, { effective_state: "live" })).toBeNull();
    expect(
      parseShopPayload(shopWorkspaceRowSchema, {
        workspace_id: ID,
        partner_type: "shop",
        application_id: ID,
        display_name: "x",
        reference: "SHP-ABCD23",
        effective_state: "suspended",
      })?.effective_state,
    ).toBe("suspended");
  });

  it("owner inputs accept only their shapes (values are the database's to judge)", () => {
    expect(
      shopChangeInput.safeParse({
        shopId: ID,
        kind: "address",
        proposed: { city: "Bhopal", landmark: null },
        reason: "Moved",
        fileId: null,
      }).success,
    ).toBe(true);
    expect(
      shopChangeInput.safeParse({
        shopId: ID,
        kind: "pan",
        proposed: {},
        reason: "x",
        fileId: null,
      }).success,
    ).toBe(false);
    expect(
      shopChangeInput.safeParse({
        shopId: "1' or '1",
        kind: "logo",
        proposed: {},
        reason: "x",
        fileId: null,
      }).success,
    ).toBe(false);
    expect(
      shopHoursInput.safeParse({ shopId: ID, week: null, closure: { on: false } }).success,
    ).toBe(true);
    expect(
      shopHoursInput.safeParse({
        shopId: ID,
        week: null,
        closure: { on: true, starts_on: "2026-12-10", ends_on: null, note: null },
      }).success,
    ).toBe(true);
    expect(
      shopFileStartInput.safeParse({ shopId: ID, purpose: "logo", mime: "image/gif", size: 10 })
        .success,
    ).toBe(false);
    expect(
      shopFileStartInput.safeParse({
        shopId: ID,
        purpose: "licence",
        mime: "application/pdf",
        size: 6_000_000,
      }).success,
    ).toBe(false);
  });
});

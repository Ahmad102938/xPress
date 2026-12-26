import { describe, expect, it } from "vitest";
import { dbCallLabel, SLOW_MS, timedFetch } from "./timing";

const BASE = "https://example.supabase.co";

describe("dbCallLabel: names only, never values", () => {
  it("rpc, table, auth and storage", () => {
    expect(dbCallLabel(`${BASE}/rest/v1/rpc/my_shop_dashboard?x=1`, "POST")).toBe(
      "rpc:my_shop_dashboard",
    );
    expect(dbCallLabel(`${BASE}/rest/v1/profiles?select=full_name&id=eq.123`)).toBe(
      "table:profiles GET",
    );
    expect(dbCallLabel(`${BASE}/auth/v1/user`)).toBe("auth:user");
    expect(dbCallLabel(`${BASE}/storage/v1/object/sign/shop-files/abc/def.png`)).toBe(
      "storage:shop-files",
    );
    expect(dbCallLabel(`${BASE}/storage/v1/object/shop-files/abc/def.png`, "POST")).toBe(
      "storage:shop-files",
    );
  });
  it("never echoes query values, ids or odd path text", () => {
    const label = dbCallLabel(`${BASE}/rest/v1/profiles?full_name=eq.Ramesh%20Kumar`);
    expect(label).not.toMatch(/Ramesh|eq\./);
    expect(dbCallLabel(`${BASE}/rest/v1/rpc/drop table;--`)).toBe("rpc:?");
    expect(dbCallLabel("not a url")).toBe("other");
  });
});

describe("timedFetch", () => {
  const ok = (async () => new Response("{}", { status: 200 })) as typeof fetch;
  function clock(steps: number[]) {
    let i = 0;
    return () => steps[i++] ?? 0;
  }

  it("development: one info line per call, with a short request id", async () => {
    const info: string[] = [];
    const f = timedFetch("12345678-aaaa-bbbb-cccc-1234567890ab", {
      base: ok,
      production: false,
      now: clock([0, 42]),
      info: (l) => info.push(l),
      warn: () => {},
    });
    await f(`${BASE}/rest/v1/rpc/my_partner_state`, { method: "POST" });
    expect(info).toEqual(["[db] rpc:my_partner_state 42ms 200 req=12345678"]);
  });

  it("production: quiet for fast calls, a warning for slow ones", async () => {
    const info: string[] = [];
    const warn: string[] = [];
    const fast = timedFetch(undefined, {
      base: ok,
      production: true,
      now: clock([0, 10]),
      info: (l) => info.push(l),
      warn: (l) => warn.push(l),
    });
    await fast(`${BASE}/auth/v1/user`);
    const slow = timedFetch(undefined, {
      base: ok,
      production: true,
      now: clock([0, SLOW_MS + 1]),
      info: (l) => info.push(l),
      warn: (l) => warn.push(l),
    });
    await slow(`${BASE}/auth/v1/user`);
    expect(info).toEqual([]);
    expect(warn).toEqual([`[db] slow auth:user ${SLOW_MS + 1}ms 200`]);
  });

  it("a network failure is logged without its message and rethrown", async () => {
    const warn: string[] = [];
    const f = timedFetch(undefined, {
      base: (async () => {
        throw new Error("connect ECONNREFUSED https://secret.example/?token=abc");
      }) as typeof fetch,
      production: true,
      now: clock([0, 5]),
      warn: (l) => warn.push(l),
    });
    await expect(f(`${BASE}/rest/v1/rpc/x`)).rejects.toThrow();
    expect(warn).toEqual(["[db] failed rpc:x 5ms"]);
  });
});

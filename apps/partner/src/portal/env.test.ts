import { describe, expect, it } from "vitest";
import { isSampleEnv } from "./env";

describe("isSampleEnv (spec §9.1, fails closed)", () => {
  it.each([
    [{ VERCEL_ENV: "preview" }, true],
    [{ VERCEL_ENV: "development" }, true],
    [{ NODE_ENV: "development" }, true],
    [{ VERCEL_ENV: "", NODE_ENV: "development" }, true],
    [{ VERCEL_ENV: "production", NODE_ENV: "development" }, false],
    [{ VERCEL_ENV: "Production" }, false],
    [{ VERCEL_ENV: "staging" }, false],
    [{ NODE_ENV: "production" }, false],
    [{ VERCEL_ENV: "", NODE_ENV: "production" }, false],
    [{ NODE_ENV: "test" }, false],
    [{}, false],
  ])("%j → %s", (env, expected) => {
    expect(isSampleEnv(env)).toBe(expected);
  });
});

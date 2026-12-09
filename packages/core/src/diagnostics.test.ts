import { describe, expect, it } from "vitest";
import { showDevDiagnostics } from "./diagnostics";

describe("showDevDiagnostics (fails closed)", () => {
  it.each([
    [{ NODE_ENV: "development" }, true],
    [{ VERCEL_ENV: "preview" }, true],
    [{ VERCEL_ENV: "development" }, true],
    [{ VERCEL_ENV: "production" }, false],
    [{ VERCEL_ENV: "preview", NEXT_PUBLIC_APP_ENV: "production" }, false],
    [{ NODE_ENV: "development", NEXT_PUBLIC_APP_ENV: "production" }, false],
    [{ NODE_ENV: "production" }, false],
    [{ VERCEL_ENV: "Production" }, false],
    [{}, false],
  ])("%j → %s", (env, expected) => {
    expect(showDevDiagnostics(env)).toBe(expected);
  });
});

// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Service-role boundary (docs/specs/partner-t2-shared-auth.md §7): inside src/auth only the limiter
 * (call A), the step-up attestation (call B) and admin staff sign-in (call C,
 * docs/specs/admin-foundation.md §9.4) may import the admin client.
 */
describe("admin client imports in src/auth", () => {
  it("are limited to limiter.ts, staff-login.ts and step-up.ts", () => {
    const dir = __dirname;
    const importers = readdirSync(dir)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .filter((file) =>
        /from\s+["'](\.\.\/admin|@acurexpress\/db\/admin)["']/.test(
          readFileSync(join(dir, file), "utf8"),
        ),
      );
    expect(importers.sort()).toEqual(["limiter.ts", "staff-login.ts", "step-up.ts"]);
  });
});

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * UI-R1 token guard (docs/specs/partner-ui-r1-doctor-profile.md §5): the shell and the doctor profile use design
 * tokens, never raw colours in class names (`bg-[#...]`, `text-[#...]`, ...). Add a token in packages/ui instead.
 */
// UI-R2 T4: the clinic profile and both dashboards too.
const ROOTS = [
  join(__dirname),
  join(__dirname, "..", "doctor-profile"),
  join(__dirname, "..", "clinic-team"),
  join(__dirname, "..", "dashboard"),
];
const RAW = /\b[a-z-]+-\[#[0-9a-fA-F]{3,8}\]/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("UI-R1 token guard", () => {
  it("has no raw colour classes in the shell, the profiles or the dashboards", () => {
    const found = ROOTS.flatMap(files).flatMap((path) =>
      (readFileSync(path, "utf8").match(RAW) ?? []).map((hit) => `${path}: ${hit}`),
    );
    expect(found).toEqual([]);
  });

  it("catches a raw colour (the pattern works)", () => {
    expect('className="bg-[#123456] text-ink"'.match(RAW)).toEqual(["bg-[#123456]"]);
  });
});

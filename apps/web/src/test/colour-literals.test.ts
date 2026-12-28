import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Colour guard for the UI-P1 folders (docs/specs/patient-ui-p1-clinic-and-booking.md §3): these components use the
 * shared tokens only, never a colour literal or an arbitrary Tailwind palette step.
 */
const SRC = join(__dirname, "..");
const DIRS = ["features/directory/clinic", "features/appointments/booking"];
const LITERAL =
  /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\([^)]*\)|\b(?:bg|text|border|ring|from|to|via)-(?:slate|gray|zinc|red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose)-\d{2,3}\b/g;

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return files(path);
    return /\.tsx?$/.test(e.name) && !e.name.includes(".test.") ? [path] : [];
  });

describe("colour literals (UI-P1)", () => {
  it("uses tokens only", () => {
    const all = DIRS.flatMap((d) => files(join(SRC, d)));
    expect(all.length).toBeGreaterThan(5);
    expect(
      all.flatMap((f) =>
        (readFileSync(f, "utf8").match(LITERAL) ?? []).map((m) => `${relative(SRC, f)}: ${m}`),
      ),
    ).toEqual([]);
  });
});

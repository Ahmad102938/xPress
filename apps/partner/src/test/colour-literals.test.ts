import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Colour guard (docs/specs/shop-partner-p1.md §17.3, §18.1): no new colour literal anywhere under src/.
 * The baseline beside this file lists every hex, rgb() and hsl() literal per file as it was before
 * P1-T3 changed any page. A file may only use literals listed for it; new surfaces use tokens.
 * Regenerate only on purpose: UPDATE_COLOUR_BASELINE=1 pnpm vitest run src/test/colour-literals.test.ts
 */
const SRC = join(__dirname, "..");
const BASELINE = join(__dirname, "colour-literals.baseline.json");
const LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\([^)]*\)/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(tsx?|css)$/.test(entry.name) && !entry.name.includes(".test.") ? [path] : [];
  });
}

function literalsByFile(): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const file of sourceFiles(SRC).sort()) {
    const found = [...new Set(readFileSync(file, "utf8").match(LITERAL) ?? [])].sort();
    if (found.length > 0) result[relative(SRC, file)] = found;
  }
  return result;
}

describe("colour literals", () => {
  it("adds no colour literal beyond the P1 baseline", () => {
    const current = literalsByFile();
    if (process.env.UPDATE_COLOUR_BASELINE) {
      writeFileSync(BASELINE, `${JSON.stringify(current, null, 2)}\n`);
    }
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, string[]>;
    const added = Object.entries(current).flatMap(([file, literals]) =>
      literals
        .filter((literal) => !(baseline[file] ?? []).includes(literal))
        .map((literal) => `${file}: ${literal}`),
    );
    expect(added).toEqual([]);
  });
});

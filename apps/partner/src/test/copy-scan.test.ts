import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Copy overrides (Seed 1 brief §11, docs/specs/partner-portal-seed1.md §11): none of these words may
 * appear anywhere in the partner app's source or messages. Case-insensitive; short acronyms use
 * word boundaries ("Odisha" is not "DISHA"). Test files are skipped because forbidden-word lists
 * (this file, config/landing.test.ts) must name the words they forbid.
 */
const FORBIDDEN: RegExp[] = [
  /\bHIPAA\b/i,
  /\bDISHA\b/i,
  /\bNABH\b/i,
  /ISO\s*27001/i,
  /NMC\s+Verified/i,
  /Verified\s+Partner/i,
  /dispatch/i,
  /\b194H\b/i,
  /\bTDS\b/i,
  /Form\s*16A/i,
  /technology\s+fee/i,
  /platform\s+fee/i,
  /Tier\s*1\b/i,
  /Toggle\s+Duty/i,
  /Instant\s+Teleconsult/i,
  /health\s+score/i,
  /\bSKUs?\b/i,
  /Rx\s+fulfil/i,
  /Live\s+sync/i,
  /auto-transfer/i,
  /\bHDFC\b/i,
  /Bluedart/i,
  /guaranteed/i,
];

const ROOT = join(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    if (/\.test\.tsx?$/.test(name)) return [];
    return /\.(tsx?|json|css|md)$/.test(name) ? [path] : [];
  });
}

describe("copy scan: forbidden claims and wording", () => {
  it("finds no forbidden word in apps/partner/src", () => {
    const hits: string[] = [];
    for (const file of files(ROOT)) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        for (const re of FORBIDDEN)
          if (re.test(line)) hits.push(`${relative(ROOT, file)}:${i + 1} ${re}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("would catch a hit (self-check)", () => {
    expect(FORBIDDEN.some((re) => re.test("Dispatch agents ready"))).toBe(true);
    expect(FORBIDDEN.some((re) => re.test("Odisha"))).toBe(false);
  });
});

// @vitest-environment node
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Every file and package an entry reaches through static and dynamic imports. */
function reach(entry: string, seen = new Map<string, string[]>()) {
  const file = resolve(entry);
  if (seen.has(file)) return seen;
  const source = readFileSync(file, "utf8");
  const names = [...source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]!);
  seen.set(file, names);
  for (const name of names.filter((n) => n.startsWith("."))) {
    const base = join(dirname(file), name);
    const found = [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), base].find(
      (p) => existsSync(p) && statSync(p).isFile(),
    );
    if (found && /\.tsx?$/.test(found)) reach(found, seen);
  }
  return seen;
}
const src = join(process.cwd(), "src");

describe("what the browser and the mobile app can reach", () => {
  it.each([
    "index.ts",
    "react/index.ts",
    "react/preview.ts",
    "hooks/index.ts",
    "csp.ts",
    "messages/index.ts",
  ])("%s never reaches server code", (entry) => {
    const graph = reach(join(src, entry));
    expect([...graph.keys()].filter((f) => f.includes("/server/"))).toEqual([]);
    expect([...graph.values()].flat()).not.toContain("livekit-server-sdk");
  });
  it.each(["index.ts", "hooks/index.ts"])("%s uses nothing the mobile app lacks", (entry) => {
    const used = [...reach(join(src, entry)).values()].flat().filter((n) => !n.startsWith("."));
    expect(used.filter((n) => !["react", "@acurexpress/api-contract"].includes(n))).toEqual([]);
  });
  it("the camera check does not load the call client", () => {
    expect([...reach(join(src, "react/preview.ts")).values()].flat().join()).not.toMatch(/livekit/);
  });
});

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLIENT_NAMESPACES } from "./client-namespaces";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("client message namespaces", () => {
  it("lists every namespace a client component reads (missing ones crash in the browser)", () => {
    const used = new Set<string>();
    for (const file of files(join(__dirname, ".."))) {
      const source = readFileSync(file, "utf8");
      if (!source.startsWith('"use client"')) continue;
      for (const match of source.matchAll(/useTranslations\("([A-Za-z]+)/g)) used.add(match[1]!);
    }
    const listed: readonly string[] = CLIENT_NAMESPACES;
    expect([...used].filter((ns) => !listed.includes(ns))).toEqual([]);
    expect(used.size).toBeGreaterThan(0);
  });
});

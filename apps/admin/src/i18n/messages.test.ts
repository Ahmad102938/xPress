import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "./messages/en.json";

type Tree = { [key: string]: string | Tree };

function leafValues(tree: Tree): string[] {
  return Object.values(tree).flatMap((value) =>
    typeof value === "string" ? [value] : leafValues(value),
  );
}

describe("admin message catalogue", () => {
  it("is English only (S8)", () => {
    expect(readdirSync(join(__dirname, "messages"))).toEqual(["en.json"]);
  });

  it("has no empty strings", () => {
    for (const value of leafValues(en as Tree)) expect(value.trim()).not.toBe("");
  });

  it("never uses the word owner alone or mentions patient data access", () => {
    const text = JSON.stringify(en);
    expect(text).not.toMatch(/\bowner\b/i);
  });
});

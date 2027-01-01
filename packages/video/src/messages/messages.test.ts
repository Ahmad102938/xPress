import { expect, it } from "vitest";
import { videoMessages } from ".";

type Tree = { [key: string]: string | Tree };
const keys = (tree: Tree, prefix = ""): string[] =>
  Object.entries(tree).flatMap(([k, v]) =>
    k === "_meta" ? [] : typeof v === "string" ? [prefix + k] : keys(v, `${prefix}${k}.`),
  );

it("Hindi has exactly the same keys as English", () => {
  expect(keys(videoMessages.hi as Tree).sort()).toEqual(keys(videoMessages.en as Tree).sort());
});

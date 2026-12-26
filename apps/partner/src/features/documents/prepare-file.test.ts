import { describe, expect, it } from "vitest";
import { DISPLAY_MAX_SIDE, fitWithin, smallestWithin, targetMime } from "./prepare-file";

describe("file preparation decisions", () => {
  const any = ["application/pdf", "image/jpeg", "image/png"] as const;
  it("keeps PNG as PNG (logo transparency) and turns JPEG/HEIC into JPEG", () => {
    expect(targetMime("image/png", any)).toBe("image/png");
    expect(targetMime("image/jpeg", any)).toBe("image/jpeg");
    expect(targetMime("image/heic", any)).toBe("image/jpeg");
    expect(targetMime("application/pdf", any)).toBe("application/pdf");
  });
  it("refuses types the doc type doesn't allow", () => {
    expect(targetMime("application/pdf", ["image/jpeg", "image/png"])).toBeNull();
    expect(targetMime("image/gif", any)).toBeNull();
    expect(targetMime("text/html", any)).toBeNull();
  });
  it("display images fit within 1024 px, keeping the shape", () => {
    expect(fitWithin(4000, 3000, DISPLAY_MAX_SIDE)).toEqual({ width: 1024, height: 768 });
    expect(fitWithin(1200, 3600, DISPLAY_MAX_SIDE)).toEqual({ width: 341, height: 1024 });
    expect(fitWithin(800, 600, DISPLAY_MAX_SIDE)).toEqual({ width: 800, height: 600 });
  });
  it("picks the smallest candidate under the 5 MB cap", () => {
    const a = { size: 300_000, id: "a" };
    const b = { size: 120_000, id: "b" };
    const huge = { size: 6_000_000, id: "huge" };
    expect(smallestWithin([a, b])?.id).toBe("b");
    expect(smallestWithin([null, a])?.id).toBe("a");
    expect(smallestWithin([huge, null])).toBeNull();
  });
});

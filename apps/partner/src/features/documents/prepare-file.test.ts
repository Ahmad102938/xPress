import { describe, expect, it } from "vitest";
import { fitWithin, targetMime } from "./prepare-file";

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
  it("caps the long side at 2000 px", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(1200, 3600)).toEqual({ width: 667, height: 2000 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

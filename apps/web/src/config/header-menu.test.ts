import { describe, expect, it } from "vitest";
import { headerMenu } from "./header-menu";

describe("header menu (DP2)", () => {
  it("shows flagged pages only while their flag is on", () => {
    const keys = (medicineSales: boolean, shopNetwork: boolean) =>
      headerMenu({ medicineSales, shopNetwork }).map((i) => i.key);
    expect(keys(false, true)).toEqual(["doctors", "clinics", "shops", "appointments"]);
    expect(keys(true, false)).toEqual(["doctors", "clinics", "medicines", "appointments"]);
  });
});

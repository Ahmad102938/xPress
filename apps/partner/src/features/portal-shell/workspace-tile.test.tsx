import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ShellWorkspace } from "./types";
import { WorkspaceTile } from "./workspace-switcher";

// S-UI1c (docs/specs/shop-logo-everywhere.md §3.3): the workspace tile shows the logo, else the initials.
const base: ShellWorkspace = {
  id: "w-1",
  type: "shop",
  doctorMode: null,
  consultMode: null,
  name: "Test1 Pharmacy",
  reference: "SHP-ABC234",
  restricted: false,
  sample: false,
  logoUrl: null,
};

describe("WorkspaceTile", () => {
  it("a real workspace with a logo shows the image from our own route", () => {
    const { container } = render(
      <WorkspaceTile ws={{ ...base, logoUrl: "/api/logo/shop/w-1?v=0a1b2c3d" }} />,
    );
    expect(container.querySelector("img")).toHaveAttribute("src", "/api/logo/shop/w-1?v=0a1b2c3d");
    expect(container.textContent).toBe("");
  });
  it("no logo: the initials, as before", () => {
    const { container } = render(<WorkspaceTile ws={base} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("TP");
  });
  it("a failed image falls back to the initials", () => {
    const { container } = render(
      <WorkspaceTile ws={{ ...base, logoUrl: "/api/logo/shop/w-1?v=0a1b2c3d" }} />,
    );
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("TP");
  });
});

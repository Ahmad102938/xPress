import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LogoImage } from "./logo-image";

// S-UI1b (docs/specs/shop-logo-preview.md §3.3): the logo, or the shop's initial when there is no link or it fails.
describe("LogoImage", () => {
  it("shows the image when there is a link", () => {
    const { container } = render(<LogoImage url="https://signed/a.png" name="Test1 Pharmacy" />);
    const img = container.querySelector("img");
    expect(img).toHaveAttribute("src", "https://signed/a.png");
    expect(img).toHaveAttribute("alt", "");
    expect(screen.queryByText("T")).toBeNull();
  });
  it("shows the initial when there is no link", () => {
    const { container } = render(<LogoImage url={null} name="test1 pharmacy" />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("T")).toBeInTheDocument();
  });
  it("falls back to the initial when the link fails (e.g. expired)", () => {
    const { container } = render(<LogoImage url="https://signed/old.png" name="Ram Medical" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("R")).toBeInTheDocument();
  });
});

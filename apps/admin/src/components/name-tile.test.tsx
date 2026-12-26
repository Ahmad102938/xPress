import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NameTile } from "./name-tile";

describe("NameTile", () => {
  it("without a logo: the first letter, no image request", () => {
    const { container } = render(<NameTile name=" test1 store" />);
    expect(container.textContent).toBe("T");
    expect(container.querySelector("img")).toBeNull();
  });
  it("with a logo: the letter until it loads, then the image", () => {
    const { container } = render(<NameTile name="Test1" logoSrc="/api/applications/x/logo" />);
    expect(container.textContent).toBe("T");
    fireEvent.load(container.querySelector("img")!);
    expect(container.textContent).toBe("");
    expect(container.querySelector("img")).toHaveAttribute("src", "/api/applications/x/logo");
  });
  it("a missing logo (404) keeps the letter", () => {
    const { container } = render(<NameTile name="Test1" logoSrc="/api/applications/x/logo" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("T");
  });
  it("no name: a question mark", () => {
    expect(render(<NameTile name={null} />).container.textContent).toBe("?");
  });
});

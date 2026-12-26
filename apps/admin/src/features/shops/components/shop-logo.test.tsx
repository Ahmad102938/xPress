import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ShopListLogo, ShopLogo } from "./shop-logo";

// S-UI1c (docs/specs/shop-logo-everywhere.md §3.4): the header shows the approved logo, else the shop icon.
const ID = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

describe("ShopLogo", () => {
  it("an approved logo: the image from the admin route, versioned by file id", () => {
    const { container } = render(
      <ShopLogo
        shopId={ID}
        logo={{ file_id: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", state: "uploaded" }}
      />,
    );
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      `/api/shops/${ID}/logo?v=0a1b2c3d`,
    );
  });
  it("no logo, or a logo not uploaded: the icon", () => {
    expect(render(<ShopLogo shopId={ID} logo={null} />).container.querySelector("img")).toBeNull();
    expect(
      render(
        <ShopLogo shopId={ID} logo={{ file_id: "x", state: "pending_check" }} />,
      ).container.querySelector("img"),
    ).toBeNull();
  });
  it("a failed image falls back to the icon", () => {
    const { container } = render(
      <ShopLogo
        shopId={ID}
        logo={{ file_id: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", state: "uploaded" }}
      />,
    );
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

describe("ShopListLogo", () => {
  it("asks the staff logo route and shows the icon until the image loads", () => {
    const { container } = render(<ShopListLogo shopId={ID} />);
    expect(container.querySelector("img")).toHaveAttribute("src", `/api/shops/${ID}/logo?v=list`);
    expect(container.querySelector("svg")).not.toBeNull();
    fireEvent.load(container.querySelector("img")!);
    expect(container.querySelector("svg")).toBeNull();
  });
  it("no logo (404): the icon stays and the image goes", () => {
    const { container } = render(<ShopListLogo shopId={ID} />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

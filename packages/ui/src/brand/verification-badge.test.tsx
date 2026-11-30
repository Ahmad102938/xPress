import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../test/render";
import {
  DoctorBadge,
  RegisteredBadge,
  RegisteredPartnerBadge,
  VerifiedBadge,
} from "./verification-badge";

describe("verification badges", () => {
  it("Verified shows text and a shield icon, never colour alone", () => {
    const { container } = renderWithIntl(<VerifiedBadge />);
    expect(screen.getByText("A-CureXpress Verified")).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("Registered shows plain text and no icon, so it cannot be mistaken for Verified", () => {
    const { container } = renderWithIntl(<RegisteredBadge />);
    expect(screen.getByText("Registered Doctor")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("DoctorBadge picks the badge from the type", () => {
    renderWithIntl(<DoctorBadge type="registered" />);
    expect(screen.queryByText("A-CureXpress Verified")).toBeNull();
    expect(screen.getByText("Registered Doctor")).toBeInTheDocument();
  });
});

describe("RegisteredPartnerBadge (docs/specs/partner-t5-screens.md R04)", () => {
  it("says Registered partner, never Doctor, and never looks like Verified", () => {
    const { container } = renderWithIntl(
      <RegisteredPartnerBadge label="Registered partner" hint="Approved" />,
    );
    expect(container.textContent).toBe("Registered partner");
    expect(container.querySelector("svg")).toBeNull();
    const verified = renderWithIntl(<VerifiedBadge />).container.firstElementChild?.className ?? "";
    expect(container.firstElementChild?.className).not.toBe(verified);
    expect(container.firstElementChild?.className).not.toContain("text-deep-blue");
  });
});

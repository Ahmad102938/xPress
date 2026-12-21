import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { CompletenessCard, PatientPreviewCard } from "./profile-aside";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("PatientPreviewCard (S-UI1 §6.2)", () => {
  it("shows the real name, hours and locality, and no distance or delivery claim", () => {
    const { container } = renderWithIntl(
      <PatientPreviewCard
        name="Test1 Medical"
        locality="Arera Colony"
        city="Bhopal"
        description=""
        openNow
        from="09:00"
        to="21:00"
        listed
      />,
    );
    expect(screen.getByText("Test1 Medical")).toBeInTheDocument();
    expect(screen.getByText(/9:00 AM – 9:00 PM/)).toBeInTheDocument();
    expect(screen.getByText(/Arera Colony, Bhopal/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/km|mins|delivery/i);
  });

  it("says closed when the shop is closed now", () => {
    renderWithIntl(
      <PatientPreviewCard
        name="X"
        locality="L"
        city="C"
        description=""
        openNow={false}
        from={null}
        to={null}
        listed={false}
      />,
    );
    expect(screen.getByText("Closed now")).toBeInTheDocument();
  });
});

describe("CompletenessCard", () => {
  it("lists only the open required steps, as links", () => {
    renderWithIntl(
      <CompletenessCard
        percent={50}
        open={[
          { key: "hours", label: "Opening hours", href: "/w/x/shop/hours" },
          { key: "documents", label: "Licences on file", href: "/w/x/documents" },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: /Opening hours/ })).toHaveAttribute(
      "href",
      "/w/x/shop/hours",
    );
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByText("50%")).toBeInTheDocument();
  });

  it("says all done at 100%", () => {
    renderWithIntl(<CompletenessCard percent={100} open={[]} />);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText("All required steps are done.")).toBeInTheDocument();
  });
});

import { screen } from "@testing-library/react";
import { Store } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { SetupChecklist } from "./setup-checklist";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const items = [
  { key: "a", label: "Shop profile", description: "Name", done: true, href: "/a", icon: Store },
];

describe("SetupChecklist", () => {
  // BP0a T0 (F-1): at 100% the checklist folds closed; the next action must stay visible.
  it("keeps the footer action visible while the steps are folded away", () => {
    renderWithIntl(
      <SetupChecklist
        title="Set up your shop"
        subtitle="All steps done"
        progressLabel="100% of setup done"
        items={items}
        footer={<button type="button">Submit profile for review</button>}
        fold={{ id: "setup", initialOpen: false, summary: "All 1 steps done" }}
      />,
    );
    // Folded content is `inert` (no focus, no clicks); the Submit button must sit outside it.
    expect(screen.getByRole("link", { name: /Shop profile/ }).closest("[inert]")).not.toBeNull();
    expect(
      screen.getByRole("button", { name: "Submit profile for review" }).closest("[inert]"),
    ).toBeNull();
  });
});

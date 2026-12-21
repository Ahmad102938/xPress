import { readFileSync } from "node:fs";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/render";
import { ExampleSection } from "@/features/portal-shell/ui/example-section";
import { NotConnectedProvider } from "@/features/portal-shell/not-connected";
import { FeedbackProvider } from "@acurexpress/ui";
import { ShopServicesForm } from "./services-form";
import {
  EXAMPLE_EARNINGS,
  EXAMPLE_REQUESTS,
  EXAMPLE_SERVICES,
  EXAMPLE_STATEMENTS,
  exampleRequests,
} from "./examples";

describe("S-UI1 example fixtures", () => {
  it("has no names, phones or real-looking ids", () => {
    expect(EXAMPLE_REQUESTS).toHaveLength(4);
    for (const r of EXAMPLE_REQUESTS) {
      expect(r.id).toMatch(/^EX-\d{4}$/);
      expect(r.customer.maskedPhone).toBe("—");
      expect(r.customer.firstNameInitial).toBe("—");
      expect(r.note).toBeNull();
    }
    expect(EXAMPLE_EARNINGS.payout.maskedEnding).toBe("0000");
    for (const s of EXAMPLE_STATEMENTS) expect(s.id).toMatch(/^EX-/);
  });

  it("dates example requests relative to now", () => {
    const now = new Date("2026-12-15T10:00:00+05:30");
    const rows = exampleRequests(now);
    for (const r of rows)
      expect(new Date(r.receivedAt).getTime()).toBeLessThanOrEqual(now.getTime());
  });

  it("examples.ts and the sample source never import each other", () => {
    const ex = readFileSync("src/features/shop/examples.ts", "utf8");
    const sample = readFileSync("src/portal/data/sample.ts", "utf8");
    expect(ex).not.toMatch(/data\/sample/);
    expect(sample).not.toMatch(/shop\/examples/);
  });
});

describe("ExampleSection", () => {
  it("shows the pill and links it for screen readers", () => {
    renderWithIntl(
      <ExampleSection>
        <p>₹4,800</p>
      </ExampleSection>,
    );
    const pill = screen.getByText("Example — not your shop's data");
    const box = pill.closest("[data-example]");
    expect(box).not.toBeNull();
    expect(pill.id).not.toBe("");
    expect(box?.getAttribute("aria-describedby")).toBe(pill.id);
  });
});

describe("Services example (S-UI1 §6.4)", () => {
  it("shows the pill and four switches, all disabled", () => {
    renderWithIntl(
      <FeedbackProvider>
        <NotConnectedProvider>
          <ShopServicesForm vm={EXAMPLE_SERVICES} example />
        </NotConnectedProvider>
      </FeedbackProvider>,
    );
    expect(screen.getByText("Example — not your shop's data")).toBeInTheDocument();
    const switches = screen.getAllByRole("switch");
    expect(switches).toHaveLength(4);
    for (const s of switches) expect(s).toBeDisabled();
  });
});

describe("Payout example (S-UI1 §6.6)", () => {
  it("shows Example Bank and the pill, and never opens a bank-details form", async () => {
    const { PayoutCard } = await import("@/features/shared/payout-card");
    renderWithIntl(
      <FeedbackProvider>
        <PayoutCard maskedEnding="0000" example />
      </FeedbackProvider>,
    );
    expect(screen.getByText(/Example Bank/)).toBeInTheDocument();
    expect(screen.getByText("Example — not your shop's data")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update payout details" })).toBeNull();
  });
});

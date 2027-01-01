import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackProvider } from "@acurexpress/ui";
import { renderWithIntl } from "@/test/render";
import type { PartnerLink } from "./data";

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions", () => ({}));

const link = (over: Partial<PartnerLink>): PartnerLink => ({
  id: "l1",
  state: "active",
  sentByUs: true,
  other: { reference: "DOC-ABC234", name: "Dr Test", detail: null },
  requestedAt: "2027-01-01T05:30:00Z",
  endedAt: null,
  endedSide: null,
  endReason: null,
  decisionReason: null,
  bookable: true,
  canTakeBookings: true,
  ...over,
});

describe("LinksView names", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_PATIENT_URL", "https://patient.example/");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("an active doctor opens their public page in a new tab; a past link stays plain text", async () => {
    const { LinksView } = await import("./links-view");
    const past = link({
      id: "l2",
      state: "expired",
      other: { reference: "DOC-ABC235", name: "Dr Past", detail: null },
    });
    renderWithIntl(
      <FeedbackProvider>
        <LinksView workspaceId="w" data={{ side: "clinic", links: [link({}), past] }} />
      </FeedbackProvider>,
    );
    const open = screen.getByRole("link", { name: /^Dr Test/ });
    expect(open).toHaveAttribute("href", "https://patient.example/doctors/DOC-ABC234");
    expect(open).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("link", { name: /Dr Past/ })).toBeNull();
    expect(screen.getByText("Dr Past")).toBeInTheDocument();
  });
});

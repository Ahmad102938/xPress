import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

const escalateItem = vi.fn();
vi.mock("./actions", () => ({
  escalateItem: (...args: unknown[]) => escalateItem(...args),
  decideProfile: vi.fn(),
  decideChange: vi.fn(),
  openShopFile: vi.fn(),
  loadShopPage: vi.fn(),
  loadChangePage: vi.fn(),
  loadHistoryPage: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { escalationActionFor, mayDecide, profileDecisionsWithEscalation } =
  await import("./decisions");
const { parseShopDetail } = await import("./schema");
const { shopFixture } = await import("./detail.fixture");
const { ChangeRequestsCard } = await import("./components/change-requests-card");
const { ShopDecisionPanel } = await import("./components/decision-panel");

const escalated = {
  ...shopFixture.change_requests[0]!,
  escalated_at: "2026-12-09T05:00:00Z",
  escalated_by: { kind: "staff" as const, name: "Test Reviewer" },
  escalation_reason: "Looks like another brand",
};

beforeEach(() => escalateItem.mockReset());

describe("escalation rules (P2 §3)", () => {
  it("ordinary reviewers escalate; seniors send back and never escalate", () => {
    expect(escalationActionFor(false, false)).toBe("escalate");
    expect(escalationActionFor(true, false)).toBeNull();
    expect(escalationActionFor(true, true)).toBe("send_back");
    expect(escalationActionFor(false, true)).toBeNull();
    expect(mayDecide(true, false)).toBe(false);
    expect(mayDecide(true, true)).toBe(true);
  });
  it("hides approve and request changes from a non-senior while escalated, keeps pause", () => {
    expect(profileDecisionsWithEscalation("in_review", true, false)).toEqual(["pause"]);
    expect(profileDecisionsWithEscalation("in_review", true, true)).toEqual([
      "approve",
      "request_changes",
      "pause",
    ]);
  });
});

describe("schema works before and after the P2 migrations (§8)", () => {
  it("parses a P1 payload and a P2 payload", () => {
    expect(parseShopDetail(shopFixture)).not.toBeNull();
    expect(
      parseShopDetail({
        ...shopFixture,
        escalated: true,
        escalated_at: "2026-12-09T05:00:00Z",
        escalated_by: { kind: "staff", name: "R" },
        escalation_reason: "x",
        can_decide_escalated: false,
        change_requests: [escalated],
        events: [
          {
            kind: "escalated",
            from_state: null,
            to_state: null,
            reason: "x",
            created_at: "2026-12-09T05:00:00Z",
            actor: { kind: "staff", name: "R" },
          },
        ],
      }),
    ).not.toBeNull();
  });
});

describe("change requests card with escalation", () => {
  it("an ordinary reviewer can escalate a pending request", async () => {
    escalateItem.mockResolvedValue({ ok: true });
    renderWithIntl(
      <ChangeRequestsCard requests={shopFixture.change_requests} canDecide reasonMinChars={10} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Escalate to a senior reviewer: Shop name/ }),
    );
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(dialog.querySelector("textarea")!, {
      target: { value: "Looks like another brand" },
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: "Escalate to a senior reviewer" }).at(-1)!,
    );
    await waitFor(() =>
      expect(escalateItem).toHaveBeenCalledWith({
        target: "change",
        id: escalated.id,
        action: "escalate",
        reason: "Looks like another brand",
      }),
    );
  });
  it("an escalated request is read-only for an ordinary reviewer, with the reason", () => {
    renderWithIntl(<ChangeRequestsCard requests={[escalated]} canDecide reasonMinChars={10} />);
    expect(
      screen.getByText(/Escalated by Test Reviewer: Looks like another brand/),
    ).toBeInTheDocument();
    expect(screen.getByText("Only a senior reviewer can decide this.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approve change/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Escalate/ })).toBeNull();
  });
  it("a senior can decide it or send it back", () => {
    renderWithIntl(
      <ChangeRequestsCard requests={[escalated]} canDecide reasonMinChars={10} senior />,
    );
    expect(screen.getByRole("button", { name: /Approve change/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send back to reviewers/ })).toBeInTheDocument();
  });
});

describe("decision panel with escalation", () => {
  it("offers Escalate on a profile in review to an ordinary reviewer", () => {
    renderWithIntl(<ShopDecisionPanel shopId="s1" state="in_review" reasonMinChars={10} />);
    expect(
      screen.getByRole("button", { name: "Escalate to a senior reviewer" }),
    ).toBeInTheDocument();
  });
  it("while escalated: only pause for an ordinary reviewer; send back for a senior", () => {
    const view = renderWithIntl(
      <ShopDecisionPanel shopId="s1" state="in_review" reasonMinChars={10} escalated />,
    );
    expect(screen.queryByRole("button", { name: "Approve profile" })).toBeNull();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    view.unmount();
    renderWithIntl(
      <ShopDecisionPanel shopId="s1" state="in_review" reasonMinChars={10} escalated senior />,
    );
    expect(screen.getByRole("button", { name: "Approve profile" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send back to reviewers" })).toBeInTheDocument();
  });
});

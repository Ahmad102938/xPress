import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

const decideProfile = vi.fn();
const decideChange = vi.fn();
vi.mock("../actions", () => ({
  decideProfile: (...args: unknown[]) => decideProfile(...args),
  decideChange: (...args: unknown[]) => decideChange(...args),
  openShopFile: vi.fn(),
  loadShopPage: vi.fn(),
  loadChangePage: vi.fn(),
  loadHistoryPage: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { ShopDecisionPanel } = await import("./decision-panel");
const { ChangeRequestsCard } = await import("./change-requests-card");
const { ShopStateLabel, LicenceLabel } = await import("./shop-status");
const { shopFixture } = await import("../detail.fixture");

beforeEach(() => {
  decideProfile.mockReset();
  decideChange.mockReset();
});

describe("ShopDecisionPanel (§7.1)", () => {
  it("offers approve, request changes and pause in review", () => {
    renderWithIntl(<ShopDecisionPanel shopId="s1" state="in_review" reasonMinChars={10} />);
    expect(screen.getByRole("button", { name: "Approve profile" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Request changes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
  });
  it("renders nothing for a suspended record", () => {
    const view = renderWithIntl(
      <ShopDecisionPanel shopId="s1" state="suspended" reasonMinChars={10} />,
    );
    expect(view.container.textContent).toBe("");
  });
  it("needs the minimum reason before a pause can be confirmed", async () => {
    decideProfile.mockResolvedValue({ ok: true, decision: "pause" });
    renderWithIntl(<ShopDecisionPanel shopId="s1" state="approved" reasonMinChars={10} />);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const dialog = await screen.findByRole("alertdialog");
    const confirm = () => screen.getAllByRole("button", { name: "Pause" }).at(-1)!;
    expect(confirm()).toHaveProperty("disabled", true);
    fireEvent.change(dialog.querySelector("textarea")!, {
      target: { value: "Complaint under review" },
    });
    expect(confirm()).toHaveProperty("disabled", false);
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(decideProfile).toHaveBeenCalledWith({
        shopId: "s1",
        decision: "pause",
        reason: "Complaint under review",
      }),
    );
    expect(await screen.findByText("Profile paused.")).toBeTruthy();
  });
  it("approves without asking for a reason and shows the error key's message", async () => {
    decideProfile.mockResolvedValue({ ok: false, error: "checklist_incomplete" });
    renderWithIntl(<ShopDecisionPanel shopId="s1" state="in_review" reasonMinChars={10} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve profile" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.querySelector("textarea")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Approve profile" }).at(-1)!);
    expect(await screen.findByText(/A required checklist step is not done/)).toBeTruthy();
  });
});

describe("ChangeRequestsCard (§7.2)", () => {
  it("shows proposed next to current with approve and reject when the reviewer can decide", () => {
    renderWithIntl(
      <ChangeRequestsCard requests={shopFixture.change_requests} canDecide reasonMinChars={10} />,
    );
    expect(screen.getByText("New Name")).toBeTruthy();
    expect(screen.getByText("Test Shop A")).toBeTruthy();
    expect(screen.getByText("Rebranded")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Approve change/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Reject change/ })).toBeTruthy();
  });
  it("hides the decision buttons for a read-only reviewer", () => {
    renderWithIntl(
      <ChangeRequestsCard
        requests={shopFixture.change_requests}
        canDecide={false}
        reasonMinChars={10}
      />,
    );
    expect(screen.queryByRole("button", { name: /Approve change/ })).toBeNull();
  });
  it("shows a stale request's message when approval fails", async () => {
    decideChange.mockResolvedValue({ ok: false, error: "stale_request" });
    renderWithIntl(
      <ChangeRequestsCard requests={shopFixture.change_requests} canDecide reasonMinChars={10} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Approve change/ }));
    await screen.findByRole("alertdialog");
    fireEvent.click(screen.getAllByRole("button", { name: "Approve change" }).at(-1)!);
    expect(await screen.findByText(/can't be applied any more/)).toBeTruthy();
  });
});

describe("status labels", () => {
  it("always pairs the colour with text", () => {
    renderWithIntl(
      <>
        <ShopStateLabel state="paused" />
        <LicenceLabel status="expired" />
        <LicenceLabel status="valid" />
      </>,
    );
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.getByText("Licence expired")).toBeTruthy();
    expect(screen.queryByText("Licence valid")).toBeNull();
  });
});

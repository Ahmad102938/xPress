import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

const revealTaxIds = vi.fn();
vi.mock("../actions", () => ({
  revealTaxIds: (...args: unknown[]) => revealTaxIds(...args),
  decide: vi.fn(),
  openDocument: vi.fn(),
  addNote: vi.fn(),
  loadQueuePage: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { TaxIdsReveal } = await import("./tax-ids-reveal");
const { DecisionPanel } = await import("./decision-panel");
const { NotesPanel } = await import("./notes-panel");
const { detailFixture } = await import("../detail.fixture");

beforeEach(() => revealTaxIds.mockReset());

describe("TaxIdsReveal (O2, TD5)", () => {
  it("shows only the last 4 until Reveal, then the values; Hide clears them", async () => {
    revealTaxIds.mockResolvedValue({ ok: true, pan: "ABCDE1234F", gstin: "23ABCDE1234F1Z8" });
    renderWithIntl(<TaxIdsReveal applicationId="b1" panLast4="234F" gstinLast4="1Z8" />);
    expect(screen.queryByText("ABCDE1234F")).toBeNull();
    expect(screen.getByText("••••••234F")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reveal PAN and GSTIN" }));
    await waitFor(() => expect(screen.getByText("ABCDE1234F")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("ABCDE1234F")).toBeNull();
  });
  it("clears the values when unmounted", async () => {
    revealTaxIds.mockResolvedValue({ ok: true, pan: "ABCDE1234F", gstin: null });
    const view = renderWithIntl(
      <TaxIdsReveal applicationId="b1" panLast4="234F" gstinLast4={null} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reveal PAN and GSTIN" }));
    await waitFor(() => expect(screen.getByText("ABCDE1234F")).toBeTruthy());
    view.unmount();
    expect(document.body.textContent).not.toContain("ABCDE1234F");
  });
});

describe("DecisionPanel", () => {
  it("offers only the allowed decisions", () => {
    renderWithIntl(
      <DecisionPanel
        applicationId="b1"
        allowed={["rejected"]}
        documents={detailFixture.documents as never}
      />,
    );
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start review" })).toBeNull();
  });
  it("renders nothing when no decision is allowed", () => {
    const view = renderWithIntl(<DecisionPanel applicationId="b1" allowed={[]} documents={[]} />);
    expect(view.container.textContent).toBe("");
  });
});

describe("NotesPanel", () => {
  it("hides the form on your own application (O5)", () => {
    renderWithIntl(<NotesPanel applicationId="b1" notes={[]} total={0} canAdd={false} />);
    expect(screen.queryByRole("button", { name: "Add note" })).toBeNull();
    expect(screen.getByText("No notes yet.")).toBeTruthy();
  });
});

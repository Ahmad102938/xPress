import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

/** P3 document verification in the admin app (docs/specs/partner-p3-document-verification.md §6). */
const verifyDocument = vi.fn();
const rejectDocuments = vi.fn();
vi.mock("./actions", () => ({
  verifyDocument: (...args: unknown[]) => verifyDocument(...args),
  rejectDocuments: (...args: unknown[]) => rejectDocuments(...args),
  openDocument: vi.fn(),
  decide: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { detailFixture } = await import("./detail.fixture");
const { parseApplicationDetail } = await import("./schema");
const documents = parseApplicationDetail(detailFixture)!.documents;
const { DocumentsCard } = await import("./components/documents-card");
const { DecisionPanel } = await import("./components/decision-panel");
const { ReviewProvider } = await import("./components/review-context");

const doc = documents[0]!;
const appId = detailFixture.application.id;
const checks = (verified: boolean) => ({
  gateOn: true,
  byId: { [doc.id]: { verified, needsReplacement: false } },
  unverified: verified ? [] : ["drug_licence"],
});
const card = (props: Partial<Parameters<typeof DocumentsCard>[0]> = {}) =>
  renderWithIntl(
    <ReviewProvider>
      <DocumentsCard
        applicationId={appId}
        documents={documents}
        missing={[]}
        canDecide
        canVerify
        checks={checks(false)}
        {...props}
      />
    </ReviewProvider>,
  );

beforeEach(() => {
  verifyDocument.mockReset();
  rejectDocuments.mockReset();
});

describe("documents card (P3 §6)", () => {
  it("shows the state with text and offers Verify while the application is with HCQ", async () => {
    verifyDocument.mockResolvedValue({ ok: true });
    card();
    expect(screen.getByText("Not verified yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Verify: Drug licence" }));
    await waitFor(() => expect(verifyDocument).toHaveBeenCalledWith({ documentId: doc.id }));
    expect(await screen.findByText("Drug licence verified.")).toBeInTheDocument();
  });

  it("hides the controls when verified, read-only or without the P3 functions", () => {
    const { unmount } = card({ checks: checks(true) });
    expect(screen.getByText("Verified by HCQ")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Verify/ })).not.toBeInTheDocument();
    unmount();
    const second = card({ canVerify: false });
    expect(screen.queryByRole("button", { name: /^Verify/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Reject:/ })).not.toBeInTheDocument();
    second.unmount();
    card({ checks: null });
    expect(screen.queryByText("Not verified yet")).not.toBeInTheDocument();
  });

  it("rejects ticked documents with their notes in one step", async () => {
    rejectDocuments.mockResolvedValue({ ok: true });
    card();
    const toggle = screen.getByRole("button", { name: "Reject: Drug licence" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Send back 1 rejected document" }));
    const confirmButtons = await screen.findAllByRole("button", {
      name: "Send back 1 rejected document",
    });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]!);
    expect(
      await screen.findAllByText("Write a note for each document you reject."),
    ).not.toHaveLength(0);
    expect(rejectDocuments).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("What should the partner fix? (shown to the partner)"), {
      target: { value: "The licence is cut off." },
    });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]!);
    await waitFor(() =>
      expect(rejectDocuments).toHaveBeenCalledWith({
        applicationId: appId,
        items: [{ documentId: doc.id, note: "The licence is cut off." }],
      }),
    );
  });
});

describe("approved clinics and doctors (L1.1 §16.3)", () => {
  it("offer Verify but never Reject", () => {
    card({ canReject: false });
    expect(screen.getByRole("button", { name: "Verify: Drug licence" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Reject:/ })).not.toBeInTheDocument();
  });
});

describe("decision panel gate (P3 §3.3)", () => {
  it("lists what is left instead of confirming an approval", () => {
    renderWithIntl(
      <ReviewProvider>
        <DecisionPanel
          applicationId={appId}
          allowed={["approved", "needs_changes", "rejected"]}
          documents={documents}
          approvalBlockedBy={["drug_licence"]}
        />
      </ReviewProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(screen.getByText("Verify every document first. Still to verify:")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Drug licence");
    expect(screen.queryByRole("button", { name: /Continue/ })).not.toBeInTheDocument();
  });
});

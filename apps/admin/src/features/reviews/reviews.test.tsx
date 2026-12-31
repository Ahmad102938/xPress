import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";
import { ReviewDecisionButtons } from "./components/review-decision";
import { parsePage, parseReviewRows, parseTab, toReviewError } from "./data";

const h = vi.hoisted(() => ({ decide: vi.fn(), refresh: vi.fn() }));
vi.mock("./actions", () => ({ decideReview: h.decide }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("@acurexpress/db/server", () => ({ createClient: vi.fn() }));

const raw = {
  id: "r1",
  version: 2,
  status: "approved",
  body: "Clear advice and a short wait.",
  report_state: "open",
  report_code: "untrue",
  doctor: { id: "d1", reference: "DOC-AAAAAA", name: "Dr Test" },
  own_record: false,
};
beforeEach(() => {
  vi.clearAllMocks();
  h.decide.mockResolvedValue({ ok: true });
});

describe("DP4 review data", () => {
  it("drops broken rows and treats an unknown own_record as own", () => {
    expect(parseReviewRows([raw, { ...raw, status: "deleted" }, null])).toHaveLength(1);
    expect(parseReviewRows([{ ...raw, own_record: undefined }])[0]?.ownRecord).toBe(true);
  });
  it("reads the address safely and maps only known errors", () => {
    expect([parseTab("reported"), parseTab("x"), parsePage("3"), parsePage("-1")]).toEqual([
      "reported",
      "pending",
      3,
      1,
    ]);
    expect(toReviewError("own_record")).toBe("own_record");
    expect(toReviewError("relation does not exist")).toBe("unavailable");
  });
});

const show = (status: "pending" | "approved", reported = false) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Kolkata">
      <ReviewDecisionButtons
        id="r1"
        version={2}
        status={status}
        reported={reported}
        reasonMinChars={10}
        doctor="Dr Test"
      />
    </NextIntlClientProvider>,
  );

describe("DP4 review decisions", () => {
  it("needs a reason to reject, and sends the version that was read", async () => {
    show("pending");
    fireEvent.click(screen.getByRole("button", { name: /^Reject/ }));
    const dialog = within(screen.getByRole("alertdialog"));
    expect(dialog.getByRole("button", { name: "Reject" })).toBeDisabled();
    fireEvent.change(dialog.getByRole("textbox"), {
      target: { value: "Please leave out the test result." },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(h.decide).toHaveBeenCalledWith({
        id: "r1",
        version: 2,
        decision: "reject",
        reason: "Please leave out the test result.",
      }),
    );
  });
  it("keeps the dialog open with the reason when the review changed", async () => {
    h.decide.mockResolvedValueOnce({ ok: false, error: "stale_request" });
    show("pending");
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Approve" }),
    );
    expect(await screen.findByText(en.reviews.errors.stale_request)).toBeVisible();
    expect(h.refresh).not.toHaveBeenCalled();
  });
  it("a published review can be taken down; Keep is only for a reported one", () => {
    const { unmount } = show("approved");
    expect(screen.queryByRole("button", { name: /^Keep/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    unmount();
    show("approved", true);
    expect(screen.getByRole("button", { name: /^Keep/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /^Take down/ })).toBeVisible();
  });
});

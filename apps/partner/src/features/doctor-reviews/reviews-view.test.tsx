import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";
import { parseDoctorReviews } from "./data";
import { DoctorReviewsView } from "./reviews-view";

const h = vi.hoisted(() => ({ report: vi.fn(), toast: vi.fn() }));
vi.mock("./actions", () => ({ reportReview: h.report }));
vi.mock("@acurexpress/db/server", () => ({ createClient: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@acurexpress/ui", async (original) => ({
  ...(await original<object>()),
  useFeedback: () => ({ toast: h.toast }),
}));

const raw = { id: "r1", version: 3, name: "Asha", month: "2026-12", body: "Clear advice." };
const show = (rows: unknown[]) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Kolkata">
      <DoctorReviewsView workspaceId="w1" reviews={parseDoctorReviews(rows)} />
    </NextIntlClientProvider>,
  );
beforeEach(() => {
  vi.clearAllMocks();
  h.report.mockResolvedValue({ ok: true });
});

it("drops broken rows and shows an empty state", () => {
  show([{ ...raw, month: "December" }, null]);
  expect(screen.getByText(en.portal.doctorReviews.empty)).toBeVisible();
});

it("reports a review with a reason, and offers no way to edit or remove it", async () => {
  show([raw]);
  expect(screen.queryByRole("button", { name: /edit|remove|delete/i })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Report/ }));
  fireEvent.click(screen.getByRole("button", { name: "Send report" }));
  expect(screen.getByRole("alert")).toHaveTextContent(en.portal.doctorReviews.choose);
  expect(h.report).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: en.portal.doctorReviews.codes.abusive }));
  fireEvent.click(screen.getByRole("button", { name: "Send report" }));
  await waitFor(() =>
    expect(h.report).toHaveBeenCalledWith({
      workspaceId: "w1",
      id: "r1",
      version: 3,
      code: "abusive",
    }),
  );
});

it("a reported review shows where it stands and cannot be reported again", () => {
  show([{ ...raw, report_state: "kept" }]);
  expect(screen.getByText(en.portal.doctorReviews.state.kept)).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Report/ })).toBeNull();
});

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DoctorReviews } from "@/features/directory/doctor/reviews";
import { renderWithIntl } from "@/test/render";
import { parseReviews, reviewSummaries, type PatientReview } from "./data";
import { ReviewCard } from "./review-card";

const h = vi.hoisted(() => ({ send: vi.fn(), del: vi.fn(), refresh: vi.fn(), toast: vi.fn() }));
vi.mock("./actions", () => ({ sendReview: h.send, deleteReview: h.del }));
vi.mock("@acurexpress/ui", async (original) => ({
  ...(await original<object>()),
  useFeedback: () => ({ toast: h.toast }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: (p: React.ComponentProps<"a">) => <a {...p} />,
  useRouter: () => ({ refresh: h.refresh }),
}));

const ID = "00000000-0000-4000-8000-000000000001";
const TEXT = "The doctor listened and explained everything clearly.";
const doctor = { reference: "DOC-AAAAAA", name: "Dr Test" };
const review = (over: Partial<PatientReview> = {}): PatientReview => ({
  appointmentId: ID,
  state: "none",
  body: null,
  rejectReason: null,
  submittedAt: null,
  shownName: "Asha",
  until: "2027-03-30T00:00:00Z",
  canWrite: true,
  canDelete: false,
  ...over,
});
const show = (over?: Partial<PatientReview>) =>
  renderWithIntl(<ReviewCard id={ID} doctor={doctor} review={review(over)} />);

beforeEach(() => {
  vi.clearAllMocks();
  h.send.mockResolvedValue({ ok: true });
  h.del.mockResolvedValue({ ok: true });
});

it("warns about health details beside the field, and refuses a short text before sending", async () => {
  show();
  const field = screen.getByRole("textbox");
  expect(field).toHaveAccessibleDescription(/health|illness/i);
  expect(screen.getByText(/Asha/)).toBeVisible();
  fireEvent.change(field, { target: { value: "Good      doctor        ok" } });
  fireEvent.click(screen.getByRole("button", { name: "Send to HCQ" }));
  expect(screen.getByRole("alert")).toBeVisible();
  expect(field).toHaveFocus();
  expect(h.send).not.toHaveBeenCalled();
});

it("sends once and keeps the text when the server refuses", async () => {
  h.send.mockResolvedValueOnce({ ok: false, error: "contact_details" });
  show();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: TEXT } });
  const button = screen.getByRole("button", { name: "Send to HCQ" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("textbox")).toHaveValue(TEXT);
  expect(h.send).toHaveBeenCalledTimes(1);
  expect(h.send).toHaveBeenCalledWith({ id: ID, body: TEXT });
});

it("waiting and published reviews cannot be edited; a published one links to the doctor", () => {
  const { unmount } = show({ state: "pending", body: TEXT, canWrite: false, canDelete: true });
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  unmount();
  show({ state: "approved", body: TEXT, canWrite: false, canDelete: true });
  expect(screen.getByRole("link")).toHaveAttribute("href", "/doctors/DOC-AAAAAA#reviews");
});

it("a rejected review shows HCQ's reason and can be corrected", async () => {
  show({
    state: "rejected",
    body: TEXT,
    rejectReason: "Please leave out the test result.",
    canDelete: true,
  });
  expect(screen.getByText("Please leave out the test result.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /^Edit/ }));
  expect(screen.getByRole("textbox")).toHaveValue(TEXT);
});

it("deletes only after a confirmation", async () => {
  show({ state: "approved", body: TEXT, canWrite: false, canDelete: true });
  fireEvent.click(screen.getByRole("button", { name: /^Delete/ }));
  expect(h.del).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /^Delete/ }));
  await waitFor(() =>
    expect(h.del).toHaveBeenCalledWith({ id: ID, doctorReference: "DOC-AAAAAA" }),
  );
});

it("reads the database's rows and gives lists the state only", () => {
  const rows = parseReviews([
    {
      appointment_id: ID,
      state: "pending",
      body: TEXT,
      until: "2027-03-30",
      can_write: false,
      can_delete: true,
    },
    { appointment_id: ID, state: "odd", until: "2027-03-30" },
    null,
  ]);
  expect(rows).toHaveLength(1);
  expect(reviewSummaries(rows)).toEqual({ [ID]: { state: "pending", canWrite: false } });
  expect(parseReviews({})).toEqual([]);
});

it("the public list shows first name, month, Verified visit and text, three at first, no score", async () => {
  const reviews = [1, 2, 3, 4].map((n) => ({
    month: "2026-12",
    body: `Review text number ${n}`,
    ...(n > 1 ? { name: "Asha" } : {}),
  }));
  const { container } = renderWithIntl(<DoctorReviews reviews={reviews} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  const first = within(screen.getAllByRole("listitem")[0] as HTMLElement);
  expect(first.getByText("Patient")).toBeVisible();
  expect(first.getByText("Verified visit")).toBeVisible();
  expect(first.getByText("Dec 2026")).toBeVisible();
  expect(container.textContent).not.toMatch(/★|out of 5|average/i);
  fireEvent.click(screen.getByRole("button", { expanded: false }));
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
});

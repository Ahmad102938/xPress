import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { parseSavedDoctors } from "./data";
import { SavedDoctorList } from "./saved-list";

const h = vi.hoisted(() => ({ save: vi.fn(), unsave: vi.fn(), toast: vi.fn() }));
vi.mock("./actions", () => ({ saveDoctor: h.save, unsaveDoctor: h.unsave }));
vi.mock("@acurexpress/ui", async (original) => ({
  ...(await original<object>()),
  useFeedback: () => ({ toast: h.toast }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: (p: React.ComponentProps<"a">) => <a {...p} />,
  useRouter: () => ({ refresh: vi.fn() }),
}));

const listed = {
  reference: "DOC-AAAAAA",
  saved_at: "2026-12-30T05:00:00Z",
  listed: true,
  name: "Dr Test",
  speciality: "General physician",
  city: "Bhopal",
  photo: "not-a-hash",
  verified: false,
};
const gone = { reference: "DOC-BBBBBB", saved_at: "2026-12-29T05:00:00Z", listed: false };

beforeEach(() => {
  vi.clearAllMocks();
  h.save.mockResolvedValue({ ok: true });
  h.unsave.mockResolvedValue({ ok: true });
});

it("reads rows, and keeps nothing about a doctor who is not listed", () => {
  const rows = parseSavedDoctors([
    listed,
    { ...gone, name: "Dr Hidden" },
    { reference: "x" },
    null,
  ]);
  expect(rows).toEqual([{ ...listed, photo: null }, gone]);
  expect(parseSavedDoctors({})).toEqual([]);
});

it("removes a listed doctor and offers Undo", async () => {
  renderWithIntl(<SavedDoctorList items={parseSavedDoctors([listed])} />);
  fireEvent.click(screen.getByRole("button", { name: /^Remove/ }));
  await waitFor(() => expect(screen.queryByText("Dr Test")).toBeNull());
  expect(h.unsave).toHaveBeenCalledWith("DOC-AAAAAA");
  h.toast.mock.calls[0]?.[0].action.onAction();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Dr Test" })).toBeVisible());
  expect(h.save).toHaveBeenCalledWith("DOC-AAAAAA");
});

it("a doctor no longer listed can be removed, without a link or Undo; a failure keeps the card", async () => {
  renderWithIntl(<SavedDoctorList items={parseSavedDoctors([gone])} />);
  expect(screen.queryByRole("link")).toBeNull();
  h.unsave.mockResolvedValueOnce({ ok: false, error: "unavailable" });
  const remove = () => screen.getByRole("button", { name: /^Remove/ });
  fireEvent.click(remove());
  await waitFor(() => expect(h.toast).toHaveBeenCalled());
  expect(h.toast.mock.calls[0]?.[0].variant).toBe("error");
  await waitFor(() => expect(remove()).toBeEnabled());
  fireEvent.click(remove());
  await waitFor(() => expect(h.toast).toHaveBeenCalledTimes(2));
  expect(h.toast.mock.calls[1]?.[0].action).toBeUndefined();
});

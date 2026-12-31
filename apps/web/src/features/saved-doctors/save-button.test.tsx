import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useReducer } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { SaveDoctorButton } from "./save-button";

const h = vi.hoisted(() => ({
  auth: { session: undefined as { state: string } | undefined, isOpen: false, openPanel: vi.fn() },
  save: vi.fn(),
  unsave: vi.fn(),
  saved: vi.fn(),
}));
vi.mock("@/features/auth/components/auth-provider", () => ({ useOptionalAuth: () => h.auth }));
vi.mock("./actions", () => ({
  saveDoctor: h.save,
  unsaveDoctor: h.unsave,
  isDoctorSaved: h.saved,
}));

const KEY = "acx:save-doctor";
const ui = (reference = "DOC-AAAAAA") => <SaveDoctorButton reference={reference} name="Dr Test" />;
const provider = (state?: string, isOpen = false) => {
  h.auth = { session: state ? { state } : undefined, isOpen, openPanel: h.auth.openPanel };
};
const saveButton = () => screen.getByRole("button", { name: /^Save this doctor: Dr Test$/ });

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  h.save.mockResolvedValue({ ok: true });
  h.unsave.mockResolvedValue({ ok: true });
  h.saved.mockResolvedValue(false);
});

it("signed out: opens sign-in, saves nothing yet, then completes the save once signed in", async () => {
  provider("signed_out");
  const { unmount } = renderWithIntl(ui());
  fireEvent.click(saveButton());
  expect(h.auth.openPanel).toHaveBeenCalledWith({ step: "start" });
  expect(h.save).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(KEY)).toContain("DOC-AAAAAA");
  unmount();
  provider("signed_in");
  renderWithIntl(ui());
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  expect(h.save).toHaveBeenCalledWith("DOC-AAAAAA");
  expect(await screen.findByRole("button", { name: /^Saved.*: Dr Test$/ })).toBeVisible();
  expect(sessionStorage.getItem(KEY)).toBeNull();
});

it.each([
  ["another doctor's", { reference: "DOC-BBBBBB", at: Date.now() }],
  ["an old", { reference: "DOC-AAAAAA", at: Date.now() - 16 * 60_000 }],
  ["a future", { reference: "DOC-AAAAAA", at: Date.now() + 60_000 }],
])("never completes %s waiting save", async (_, intent) => {
  sessionStorage.setItem(KEY, JSON.stringify(intent));
  provider("signed_in");
  renderWithIntl(ui());
  await waitFor(() => expect(h.saved).toHaveBeenCalled());
  expect(h.save).not.toHaveBeenCalled();
});

it("forgets the save when the panel closes without signing in, or a page loads signed out", async () => {
  provider("signed_out");
  let rerender = () => {};
  function Host() {
    const [, again] = useReducer((n: number) => n + 1, 0);
    rerender = again;
    return ui();
  }
  const { unmount } = renderWithIntl(<Host />);
  fireEvent.click(saveButton());
  provider("signed_out", true);
  act(() => rerender());
  expect(sessionStorage.getItem(KEY)).not.toBeNull();
  provider("signed_out", false);
  act(() => rerender());
  expect(sessionStorage.getItem(KEY)).toBeNull();
  unmount();
  sessionStorage.setItem(KEY, JSON.stringify({ reference: "DOC-AAAAAA", at: Date.now() }));
  renderWithIntl(ui());
  expect(sessionStorage.getItem(KEY)).toBeNull();
});

it("says Saved only after the server confirmed, and shows a refusal", async () => {
  provider("signed_in");
  let answer: (v: unknown) => void = () => {};
  h.save.mockReturnValueOnce(new Promise((r) => (answer = r)));
  renderWithIntl(ui());
  await waitFor(() => expect(h.saved).toHaveBeenCalled());
  fireEvent.click(saveButton());
  expect(screen.queryByRole("button", { name: /^Saved.*: Dr Test$/ })).toBeNull();
  await act(async () => answer({ ok: false, error: "limit_reached" }));
  expect(screen.getByRole("status")).not.toBeEmptyDOMElement();
  expect(screen.queryByRole("button", { name: /^Saved.*: Dr Test$/ })).toBeNull();
});

it("shows a saved doctor and removes it", async () => {
  provider("signed_in");
  h.saved.mockResolvedValue(true);
  renderWithIntl(ui());
  fireEvent.click(await screen.findByRole("button", { name: /^Saved.*: Dr Test$/ }));
  expect(h.unsave).toHaveBeenCalledWith("DOC-AAAAAA");
  expect(await screen.findByRole("button", { name: "Save this doctor: Dr Test" })).toBeVisible();
});

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

const actions = vi.hoisted(() => ({
  addPhone: vi.fn(),
  verifyAddPhone: vi.fn(),
  addEmail: vi.fn(),
  verifyAddEmail: vi.fn(),
  connectGoogle: vi.fn(),
  setMarketing: vi.fn(),
  reverifyOptions: vi.fn(async () => ({
    ok: true,
    channels: [{ channel: "email", masked: "a•••@example.test" }],
  })),
  sendReverifyCode: vi.fn(async () => ({ ok: true })),
  verifyReverifyCode: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../actions", () => actions);
const refresh = vi.fn();
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}));

const { ContactActions } = await import("./contact-actions");

// Multi-step flows run several transitions; 3 s waits keep a busy machine from flaking.
// Generous wait: the dialog chain is slow when every workspace runs its tests in parallel.
const slow = { timeout: 10_000 };

/** Clicks a submit button once it is enabled: a step's fields show before its transition ends. */
async function clickWhenEnabled(name: string) {
  const button = screen.getByRole("button", { name });
  await waitFor(() => expect(button).toBeEnabled(), slow);
  fireEvent.click(button);
}

const base = {
  phone: null,
  email: "a@example.test",
  googleConnected: false,
  googleEnabled: true,
  marketing: false,
  initialResult: null,
};

beforeEach(() => {
  // mockReset, not clearAllMocks: queued mockResolvedValueOnce answers left by a test that stopped early must never
  // reach the next test. Then restore the re-verify defaults.
  for (const fn of Object.values(actions)) fn.mockReset();
  refresh.mockReset();
  actions.reverifyOptions.mockImplementation(async () => ({
    ok: true,
    channels: [{ channel: "email", masked: "a•••@example.test" }],
  }));
  actions.sendReverifyCode.mockImplementation(async () => ({ ok: true }));
  actions.verifyReverifyCode.mockImplementation(async () => ({ ok: true }));
});

// The slow steps wait up to 10 s (`slow`), so the test itself needs more than the default 5 s.
describe("ContactActions", { timeout: 15_000 }, () => {
  it("lists contacts masked and offers to add what is missing or change what exists", () => {
    renderWithIntl(<ContactActions {...base} />);
    expect(screen.getByText("•@example.test")).toBeInTheDocument();
    expect(screen.queryByText("a@example.test")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add mobile number" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add email" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect Google" })).toBeInTheDocument();
  });

  it("opens the re-verify dialog when the server asks for a recent sign-in, then retries", async () => {
    actions.addPhone
      .mockResolvedValueOnce({ ok: false, error: "reauth_required" })
      .mockResolvedValueOnce({ ok: true });
    renderWithIntl(<ContactActions {...base} />);
    fireEvent.click(screen.getByRole("button", { name: "Add mobile number" }));
    fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "9000000002" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(
      await screen.findByRole("dialog", { name: "Confirm it's you to add a mobile number" }, slow),
    ).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }, slow));
    fireEvent.change(await screen.findByLabelText("6-digit code", undefined, slow), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(actions.addPhone).toHaveBeenCalledTimes(2), slow);
    expect(actions.verifyReverifyCode).toHaveBeenCalledWith({ channel: "email", code: "123456" });
    expect(
      await screen.findByLabelText(/Enter the 6-digit code we sent to/, undefined, slow),
    ).toBeInTheDocument();
  });

  it("adds a phone after the code (CUJ 6)", async () => {
    actions.addPhone.mockResolvedValue({ ok: true });
    actions.verifyAddPhone.mockResolvedValue({ ok: true });
    renderWithIntl(<ContactActions {...base} />);
    fireEvent.click(screen.getByRole("button", { name: "Add mobile number" }));
    fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "9000000002" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const code = await screen.findByLabelText(
      /Enter the 6-digit code we sent to \+91 •••••• 0002/,
      undefined,
      slow,
    );
    fireEvent.change(code, { target: { value: "123456" } });
    await clickWhenEnabled("Verify code");
    expect(await screen.findByRole("status", undefined, slow)).toHaveTextContent(
      "Mobile number added.",
    );
    expect(actions.verifyAddPhone).toHaveBeenCalledWith({ phone: "+919000000002", code: "123456" });
    expect(refresh).toHaveBeenCalled();
  });

  it("shows 'already in use' before any code (accepted v1 limitation)", async () => {
    actions.addPhone.mockResolvedValue({ ok: false, error: "in_use_phone" });
    renderWithIntl(<ContactActions {...base} />);
    fireEvent.click(screen.getByRole("button", { name: "Add mobile number" }));
    fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "9000000002" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert", undefined, slow)).toHaveTextContent(
      "This number is already in use.",
    );
  });

  it("explains an email that is already in use (CUJ 7)", async () => {
    actions.addEmail.mockResolvedValue({ ok: false, error: "in_use_email" });
    renderWithIntl(<ContactActions {...base} email={null} phone="+919000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Add email" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "b@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert", undefined, slow)).toHaveTextContent(
      "This email is already in use. Log in with it, or use a different email.",
    );
  });

  describe("changing an existing email takes a code from each address", () => {
    async function openChange() {
      actions.addEmail.mockResolvedValue({ ok: true });
      renderWithIntl(<ContactActions {...base} supportHref="/support" />);
      fireEvent.click(screen.getByRole("button", { name: "Change" }));
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@example.test" } });
      fireEvent.click(screen.getByRole("button", { name: "Send codes" }));
      await screen.findByLabelText(/\(new email\)/, undefined, slow);
      // The fields show before the send finishes; the submit button stays disabled until it does.
      await waitFor(
        () => expect(screen.getByRole("button", { name: "Verify codes" })).toBeEnabled(),
        slow,
      );
    }
    const newField = () => screen.getByLabelText(/\(new email\)/);
    const currentField = () => screen.getByLabelText(/\(current email\)/);
    const verify = () => clickWhenEnabled("Verify codes");

    it("shows two fields, one per address, and the support line", async () => {
      await openChange();
      expect(screen.getByText("Enter the code from each email we sent.")).toBeInTheDocument();
      expect(screen.getByLabelText("Code from n•••@example.test (new email)")).toBeInTheDocument();
      expect(screen.getByLabelText("Code from •@example.test (current email)")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Contact support" })).toHaveAttribute(
        "href",
        "/support",
      );
      await waitFor(() => expect(newField()).toHaveFocus(), slow);
    });

    it("keeps a confirmed code and asks for the other one", async () => {
      await openChange();
      actions.verifyAddEmail.mockResolvedValueOnce({ ok: true, emailChange: "waiting" });
      fireEvent.change(newField(), { target: { value: "111111" } });
      await verify();
      expect(
        await screen.findByText("One code confirmed. Enter the other code.", undefined, slow),
      ).toBeInTheDocument();
      expect(newField()).toHaveAttribute("readonly");
      expect(screen.getByText("Confirmed")).toBeInTheDocument();
      expect(screen.getByText("Enter the 6-digit code.")).toBeInTheDocument();
      expect(actions.verifyAddEmail).toHaveBeenCalledTimes(1);
      expect(actions.verifyAddEmail).toHaveBeenCalledWith({
        email: "new@example.test",
        code: "111111",
        address: "new",
      });
      await waitFor(() => expect(currentField()).toHaveFocus(), slow);
    });

    it("checks both fields in one go, new first, and says done with the masked address", async () => {
      await openChange();
      actions.verifyAddEmail
        .mockResolvedValueOnce({ ok: true, emailChange: "waiting" })
        .mockResolvedValueOnce({ ok: true, emailChange: "done" });
      fireEvent.change(newField(), { target: { value: "111111" } });
      fireEvent.change(currentField(), { target: { value: "222222" } });
      await verify();
      expect(
        await screen.findByText(
          "Email changed. Use n•••@example.test to log in from now on.",
          undefined,
          slow,
        ),
      ).toBeInTheDocument();
      expect(actions.verifyAddEmail.mock.calls.map((c) => c[0].address)).toEqual([
        "new",
        "current",
      ]);
      expect(refresh).toHaveBeenCalled();
    });

    it("puts a wrong code on its own field and keeps the other confirmed", async () => {
      await openChange();
      actions.verifyAddEmail
        .mockResolvedValueOnce({ ok: true, emailChange: "waiting" })
        .mockResolvedValueOnce({ ok: false, error: "invalid_or_expired" });
      fireEvent.change(newField(), { target: { value: "111111" } });
      fireEvent.change(currentField(), { target: { value: "999999" } });
      await verify();
      await waitFor(() => expect(currentField()).toHaveAttribute("aria-invalid", "true"), slow);
      expect(newField()).toHaveAttribute("readonly");
      expect(currentField()).not.toHaveAttribute("readonly");
    });

    it("sends nothing for empty fields", async () => {
      await openChange();
      await verify();
      expect(await screen.findAllByText("Enter the 6-digit code.", undefined, slow)).toHaveLength(
        2,
      );
      expect(actions.verifyAddEmail).not.toHaveBeenCalled();
    });

    it("goes back to the email step when the codes can't finish the change", async () => {
      await openChange();
      actions.verifyAddEmail.mockResolvedValueOnce({ ok: false, error: "restart" });
      fireEvent.change(newField(), { target: { value: "111111" } });
      await verify();
      expect(await screen.findByRole("alert", undefined, slow)).toHaveTextContent(
        "Those codes can't be used any more. Send new codes.",
      );
      expect(screen.getByLabelText("Email")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus(), slow);
    });

    it("starts again after both codes were accepted but the change did not finish", async () => {
      await openChange();
      actions.verifyAddEmail.mockResolvedValue({ ok: true, emailChange: "waiting" });
      fireEvent.change(newField(), { target: { value: "111111" } });
      fireEvent.change(currentField(), { target: { value: "222222" } });
      await verify();
      expect(await screen.findByRole("alert", undefined, slow)).toHaveTextContent(
        "Those codes can't be used any more.",
      );
    });

    it("starts again after a re-verify instead of retrying a code that no longer works", async () => {
      await openChange();
      actions.verifyAddEmail.mockResolvedValueOnce({ ok: false, error: "reauth_required" });
      fireEvent.change(newField(), { target: { value: "111111" } });
      await verify();
      await screen.findByRole("dialog", undefined, slow);
      fireEvent.click(await screen.findByRole("button", { name: "Send code" }, slow));
      fireEvent.change(await screen.findByLabelText("6-digit code", undefined, slow), {
        target: { value: "123456" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
      expect(await screen.findByRole("alert", undefined, slow)).toHaveTextContent(
        "Those codes can't be used any more.",
      );
      expect(actions.verifyAddEmail).toHaveBeenCalledTimes(1);
    });

    it("hides the support line when there are no real support contacts", async () => {
      actions.addEmail.mockResolvedValue({ ok: true });
      renderWithIntl(<ContactActions {...base} />);
      fireEvent.click(screen.getByRole("button", { name: "Change" }));
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@example.test" } });
      fireEvent.click(screen.getByRole("button", { name: "Send codes" }));
      await screen.findByLabelText(/\(new email\)/, undefined, slow);
      expect(screen.queryByRole("link", { name: "Contact support" })).not.toBeInTheDocument();
    });

    it("adding an email to a phone account still shows one field", async () => {
      actions.addEmail.mockResolvedValue({ ok: true });
      actions.verifyAddEmail.mockResolvedValue({ ok: true, emailChange: "done" });
      renderWithIntl(<ContactActions {...base} email={null} phone="+919000000001" />);
      fireEvent.click(screen.getByRole("button", { name: "Add email" }));
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "b@example.test" } });
      fireEvent.click(screen.getByRole("button", { name: "Send code" }));
      fireEvent.change(await screen.findByLabelText(/Enter the 6-digit code/, undefined, slow), {
        target: { value: "123456" },
      });
      expect(screen.queryByLabelText(/\(current email\)/)).not.toBeInTheDocument();
      await clickWhenEnabled("Verify code");
      expect(await screen.findByText(/Email added/, undefined, slow)).toBeInTheDocument();
    });

    it("renders the code step in Hindi", async () => {
      actions.addEmail.mockResolvedValue({ ok: true });
      renderWithIntl(<ContactActions {...base} />, { locale: "hi" });
      fireEvent.click(screen.getByRole("button", { name: "बदलें" }));
      fireEvent.change(screen.getByLabelText("ईमेल"), { target: { value: "new@example.test" } });
      fireEvent.click(screen.getByRole("button", { name: "कोड भेजें" }));
      expect(await screen.findByLabelText(/नया ईमेल/, undefined, slow)).toBeInTheDocument();
      expect(screen.getByLabelText(/मौजूदा ईमेल/)).toBeInTheDocument();
    });
  });

  it.each([
    ["google", "Google is connected."],
    ["in_use_google", "This Google account is already in use."],
    ["cancelled", "Nothing was changed."],
  ])("shows the Google callback result %s", (result, text) => {
    renderWithIntl(<ContactActions {...base} initialResult={result} />);
    expect(screen.getByText(new RegExp(text))).toBeInTheDocument();
  });

  it("saves the marketing choice", async () => {
    actions.setMarketing.mockResolvedValue({ ok: true });
    renderWithIntl(<ContactActions {...base} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Send me health tips and offers" }));
    await waitFor(() => expect(actions.setMarketing).toHaveBeenCalledWith({ granted: true }));
    expect(await screen.findByText("Your choice is saved.")).toBeInTheDocument();
  });

  it("renders in Hindi", () => {
    renderWithIntl(<ContactActions {...base} />, { locale: "hi" });
    expect(screen.getByRole("button", { name: "मोबाइल नंबर जोड़ें" })).toBeInTheDocument();
  });
});

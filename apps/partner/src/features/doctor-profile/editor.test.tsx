import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { istDate } from "@acurexpress/core";
import { FeedbackProvider } from "@acurexpress/ui";
import { renderWithIntl } from "@/test/render";
import type { DoctorPreviewPlaces, DoctorProfileData } from "./data";
import { requestDoctorChange } from "./change-actions";
import { parseDoctorProfile } from "./data";
import { DoctorProfileEditor } from "./editor";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/w/d1/doctor/profile",
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("./actions", () => ({ saveDoctorProfile: vi.fn(async () => ({ ok: true })) }));
vi.mock("./change-actions", () => ({
  finalizeDoctorFile: vi.fn(),
  requestDoctorChange: vi.fn(),
  startDoctorFile: vi.fn(),
  submitDoctorAgreement: vi.fn(),
  withdrawDoctorChange: vi.fn(),
}));
vi.mock("@acurexpress/db/client", () => ({ createClient: vi.fn() }));

/** A date `days` from today (IST), as the database sends it. */
const inDays = (days: number) => istDate(new Date(Date.now() + days * 86_400_000));

function profile(over: Partial<DoctorProfileData> = {}): DoctorProfileData {
  return {
    reference: "DOC-TEST01",
    fullName: "Test Doctor",
    qualifications: "MBBS",
    speciality: "General physician",
    registrationNumber: "REG-ONCE-123",
    stateCouncil: "Test Council",
    consultMode: "both",
    registrationVerified: true,
    biography: "Synthetic biography.",
    languages: ["Hindi"],
    yearsExperience: 9,
    verification: { state: "registered", validUntil: null, verifiedOn: null, revokeReason: null },
    bookingEnabled: false,
    agreementUploadedOn: null,
    changes: [],
    ...over,
  };
}

const places: DoctorPreviewPlaces = {
  clinics: [{ reference: "CLN-AAAA", name: "Test Clinic One", feePaise: 50_000 }],
  online: { feePaise: 40_000 },
  publicUrl: null,
};

function show(data: DoctorProfileData, p: DoctorPreviewPlaces | null = places) {
  return renderWithIntl(
    <FeedbackProvider>
      <DoctorProfileEditor workspaceId="d1" data={data} places={p} />
    </FeedbackProvider>,
  );
}

const strip = () => within(screen.getByRole("region", { name: "Your status" }));
const preview = () => within(screen.getByRole("region", { name: "How patients see you" }));

describe("UI-R1 status strip", () => {
  it("verified with time left: badge, valid-until and months left", () => {
    show(
      profile({
        verification: {
          state: "verified",
          validUntil: inDays(200),
          verifiedOn: inDays(-165),
          revokeReason: null,
        },
        bookingEnabled: true,
      }),
    );
    expect(strip().getByText("A-CureXpress Verified")).toBeInTheDocument();
    expect(strip().getByText(/^Valid until /)).toBeInTheDocument();
    expect(strip().getByText(/^\d+ months left$/)).toBeInTheDocument();
    expect(strip().queryByText("Renewal due soon")).toBeNull();
    expect(strip().getByText("Switched on by HCQ")).toBeInTheDocument();
  });

  it("expiring within two months: amber renewal note pointing to support (no renewal button)", () => {
    show(
      profile({
        verification: {
          state: "verified",
          validUntil: inDays(30),
          verifiedOn: null,
          revokeReason: null,
        },
      }),
    );
    expect(strip().getByText("Renewal due soon")).toBeInTheDocument();
    expect(strip().getByText("Contact partner support to renew.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /renew/i })).toBeNull();
  });

  it("expired: Registered Doctor, the date, and copy that never says bookings stop", () => {
    show(
      profile({
        verification: {
          state: "expired",
          validUntil: inDays(-3),
          verifiedOn: null,
          revokeReason: null,
        },
        bookingEnabled: true,
      }),
    );
    expect(strip().getByText("Registered Doctor")).toBeInTheDocument();
    expect(strip().getByText(/^Expired on /)).toBeInTheDocument();
    expect(strip().getByText(/Your listing and bookings do not change/)).toBeInTheDocument();
    expect(screen.queryByText("A-CureXpress Verified")).toBeNull();
  });

  it("revoked shows HCQ's reason; bookings off says HCQ decides", () => {
    show(
      profile({
        verification: {
          state: "revoked",
          validUntil: null,
          verifiedOn: null,
          revokeReason: "Test reason",
        },
      }),
    );
    expect(strip().getByText("Verification revoked")).toBeInTheDocument();
    expect(strip().getByText("HCQ's reason: Test reason")).toBeInTheDocument();
    expect(strip().getByText("Not switched on (HCQ decides)")).toBeInTheDocument();
  });

  it("agreement on file shows the chip and the replace action", () => {
    show(profile({ agreementUploadedOn: "2026-12-13" }));
    expect(strip().getByText("On file")).toBeInTheDocument();
    expect(strip().getByText(/^Uploaded /)).toBeInTheDocument();
    expect(strip().getByText("Upload a new copy")).toBeInTheDocument();
  });
});

describe("UI-R1 live preview", () => {
  it("follows the form: biography, years (stepper) and a new language chip", () => {
    show(profile());
    fireEvent.change(screen.getByLabelText(/^Biography/), { target: { value: "New words here." } });
    expect(preview().getByText("New words here.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "One year more" }));
    expect(preview().getByText(/10 years of experience/)).toBeInTheDocument();
    const languages = screen.getByLabelText(/^Languages you consult in/);
    fireEvent.change(languages, { target: { value: "Urdu" } });
    fireEvent.keyDown(languages, { key: "Enter" });
    expect(preview().getByText(/Hindi, Urdu/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Hindi" }));
    expect(preview().queryByText(/Hindi/)).toBeNull();
  });

  it("shows clinics with fees, online as not bookable, and no Book button", () => {
    show(profile());
    expect(preview().getByText("Test Clinic One")).toBeInTheDocument();
    expect(preview().getByText("₹500")).toBeInTheDocument();
    expect(preview().getByText("₹400 · not bookable yet")).toBeInTheDocument();
    expect(preview().queryByRole("button", { name: /book/i })).toBeNull();
    expect(preview().queryByRole("link", { name: /Open public page/ })).toBeNull();
  });

  it("falls back truthfully: no biography, no clinic link, loader unavailable", () => {
    const { unmount } = show(profile({ biography: "" }), {
      clinics: [],
      online: null,
      publicUrl: null,
    });
    expect(preview().getByText("No biography yet.")).toBeInTheDocument();
    expect(preview().getByText(/You are not linked to a clinic yet\./)).toBeInTheDocument();
    expect(preview().queryByText(/^Online$/)).toBeNull();
    unmount();
    show(profile(), null);
    expect(preview().getByText("Your clinics could not be loaded right now.")).toBeInTheDocument();
  });

  it("links the public page only when listed", () => {
    show(profile(), { ...places, publicUrl: "https://example.test/doctors/DOC-TEST01" });
    expect(preview().getByRole("link", { name: /Open public page/ })).toHaveAttribute(
      "href",
      "https://example.test/doctors/DOC-TEST01",
    );
  });
});

describe("UI-R1 credentials table", () => {
  it("shows No change pending, Under review with what was asked, and the last rejection", () => {
    show(
      profile({
        changes: [
          {
            id: "p1",
            kind: "qualifications",
            proposed: { qualifications: "MBBS, MD", speciality: "Medicine" },
            status: "pending",
            decisionReason: null,
            requestedAt: "2026-12-24T10:00:00Z",
          },
          {
            id: "r1",
            kind: "name",
            proposed: {},
            status: "rejected",
            decisionReason: "Unclear proof",
          },
        ],
      }),
    );
    const table = within(screen.getByRole("table"));
    const row = (name: RegExp) => within(table.getByRole("rowheader", { name }).closest("tr")!);
    expect(
      row(/^Qualifications and speciality$/).getByText(/^Under review · /),
    ).toBeInTheDocument();
    expect(
      row(/^Qualifications and speciality$/).getByText("Asked for: MBBS, MD · Medicine"),
    ).toBeInTheDocument();
    expect(
      row(/^Qualifications and speciality$/).getByRole("button", { name: /Withdraw request/ }),
    ).toBeInTheDocument();
    expect(row(/^Name$/).getByText("No change pending")).toBeInTheDocument();
    expect(row(/^Name$/).getByText(/Unclear proof/)).toBeInTheDocument();
    expect(row(/^Name$/).getByRole("button", { name: /Request a change/ })).toBeInTheDocument();
  });

  it("states each credential fact once (the preview being the picture of the public card)", () => {
    const { container } = show(profile());
    const text = container.textContent ?? "";
    expect(text.split("REG-ONCE-123").length - 1).toBe(1);
    expect(text.split("DOC-TEST01").length - 1).toBe(1);
  });
});

describe("UI-R1 form", () => {
  it("enables Discard only with changes, and Discard restores the saved values", () => {
    show(profile());
    const discard = screen.getAllByRole("button", { name: "Discard" })[0]!;
    expect(discard).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Biography/), { target: { value: "Changed." } });
    expect(discard).toBeEnabled();
    fireEvent.click(discard);
    expect(screen.getByLabelText(/^Biography/)).toHaveValue("Synthetic biography.");
  });

  it("refuses verification wording in the biography (same rule as the server)", () => {
    show(profile());
    fireEvent.change(screen.getByLabelText(/^Biography/), {
      target: { value: "A verified doctor." },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Save changes" })[0]!);
    expect(screen.getAllByText(/Remove the words/).length).toBeGreaterThan(0);
  });
});

describe("UI-R1 payload", () => {
  it("reads the verification start date", () => {
    const d = parseDoctorProfile({
      reference: "DOC-X",
      verification: { state: "verified", valid_until: "2027-12-07", verified_on: "2026-12-07" },
    });
    expect(d?.verification.verifiedOn).toBe("2026-12-07");
  });
});

describe("UI-R1 T3: unsaved changes", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks before an in-app link leaves unsaved changes; Stay keeps them, Leave follows the link", async () => {
    show(profile(), { clinics: [], online: null, publicUrl: null });
    const link = screen.getByRole("link", { name: "Linked clinics" });
    const followed = vi.fn();
    // Counts clicks on the link that nothing cancelled (the browser would follow those).
    document.addEventListener("click", (e) => {
      if (e.target === link && !e.defaultPrevented) followed();
    });
    fireEvent.click(link);
    expect(followed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();

    fireEvent.change(screen.getByLabelText(/^Biography/), { target: { value: "Changed." } });
    fireEvent.click(link);
    const dialog = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    expect(followed).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Stay on this page" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByLabelText(/^Biography/)).toHaveValue("Changed.");

    fireEvent.click(link);
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Leave without saving",
      }),
    );
    expect(followed).toHaveBeenCalledTimes(2);
  });

  it("warns on reload only while there are unsaved changes", () => {
    show(profile());
    const before = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(before()).toBe(false);
    fireEvent.change(screen.getByLabelText(/^Biography/), { target: { value: "Changed." } });
    expect(before()).toBe(true);
  });

  it("shows one Save at a time: the sticky bar only while the card's own buttons are off screen", () => {
    let report: (visible: boolean) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
          report = (visible) => cb([{ isIntersecting: visible }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    show(profile());
    act(() => report(true));
    fireEvent.change(screen.getByLabelText(/^Biography/), { target: { value: "Changed." } });
    expect(screen.getAllByRole("button", { name: "Save changes" })).toHaveLength(1);
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    act(() => report(false));
    expect(screen.getAllByRole("button", { name: "Save changes" })).toHaveLength(2);
  });
});

describe("UI-R1 T3: request-a-change dialog", () => {
  const open = (name: RegExp) => {
    fireEvent.click(screen.getByRole("button", { name }));
    return within(screen.getByRole("dialog"));
  };

  it("shows the current value, the D3 note, and focuses the first field to fix", async () => {
    show(profile());
    const dialog = open(/Request a change: Name/);
    expect(dialog.getByRole("heading", { name: "Request a change: Name" })).toBeInTheDocument();
    await waitFor(() => expect(dialog.getByLabelText(/^New full name/)).toHaveFocus());
    expect(dialog.getByText("Current value")).toBeInTheDocument();
    expect(dialog.getByText("Test Doctor")).toBeInTheDocument();
    expect(
      dialog.getByText(/your A-CureXpress Verified badge is paused and bookings are switched off/),
    ).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText(/^New full name/), { target: { value: "X" } });
    fireEvent.click(dialog.getByRole("button", { name: "Send to HCQ" }));
    expect(dialog.getByText("Use 2 to 80 characters.")).toBeInTheDocument();
    expect(dialog.getByText("Attach a proof document.")).toBeInTheDocument();
    await waitFor(() => expect(dialog.getByLabelText(/^New full name/)).toHaveFocus());
    expect(requestDoctorChange).not.toHaveBeenCalled();
  });

  it("picks the proof by drop: name and size, then Remove brings the picker back", () => {
    show(profile());
    const dialog = open(/Request a change: Medical registration/);
    const file = new File(["x".repeat(2048)], "certificate.pdf", { type: "application/pdf" });
    fireEvent.drop(dialog.getByText("Drag a file here, or").parentElement!, {
      dataTransfer: { files: [file] },
    });
    expect(dialog.getByText("certificate.pdf")).toBeInTheDocument();
    expect(dialog.getByText("2 KB")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Remove certificate.pdf" }));
    expect(dialog.getByText("choose a file")).toBeInTheDocument();
  });

  it("consultation mode uses radio cards, needs no proof, and sends the chosen mode", async () => {
    vi.mocked(requestDoctorChange).mockResolvedValueOnce({ ok: true });
    show(profile({ consultMode: "both" }));
    const dialog = open(/Request a change: Consultation mode/);
    expect(dialog.getByRole("radio", { name: "Online and at a clinic" })).toBeChecked();
    await waitFor(() =>
      expect(dialog.getByRole("radio", { name: "Online and at a clinic" })).toHaveFocus(),
    );
    expect(dialog.queryByText(/badge is paused/)).toBeNull();
    expect(dialog.getByText("HCQ reviews this change before patients see it.")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("radio", { name: "Online only" }));
    fireEvent.click(dialog.getByRole("button", { name: "Send to HCQ" }));
    await waitFor(() =>
      expect(requestDoctorChange).toHaveBeenCalledWith({
        workspaceId: "d1",
        kind: "consult_mode",
        consultMode: "online",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Cancel closes the dialog and returns focus to the row's button", async () => {
    show(profile());
    const trigger = screen.getByRole("button", { name: /Request a change: Qualifications/ });
    fireEvent.click(trigger);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

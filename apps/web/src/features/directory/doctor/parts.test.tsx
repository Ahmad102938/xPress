import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { BookingBar, BookingPanel, ClinicBookButton, VisitProvider } from "./booking-panel";
import { CheckDialog } from "./check-dialog";
import { ClinicTimings } from "./clinic-timings";
import { DoctorPhoto } from "./doctor-photo";
import type { BookingClinic } from "./model";
import { ShareButton } from "./share-button";

const { check, push, openPanel, auth } = vi.hoisted(() => ({
  check: vi.fn(),
  push: vi.fn(),
  openPanel: vi.fn(),
  auth: { state: "signed_in" as string | null },
}));
vi.mock("@/features/appointments/check-visit-time", () => ({ checkVisitTime: check }));
vi.mock("@/features/auth/components/auth-provider", () => ({
  useOptionalAuth: () => ({ session: auth.state ? { state: auth.state } : null, openPanel }),
}));
type Href = { pathname: string; query: Record<string, string> };
const address = (h: Href) => `${h.pathname}?${new URLSearchParams(h.query)}`;
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: (h: Href) => push(address(h)) }),
  getPathname: ({ href }: { href: Href }) => address(href),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const NOW = "2026-12-30T05:00:00.000Z"; // Wed, 10:30 AM IST
const clinic = (n: string, more: Partial<BookingClinic> = {}): BookingClinic => ({
  reference: `CLN-${n.repeat(6)}`,
  name: `Clinic ${n}`,
  city: "Bhopal",
  feePaise: 50000,
  action: "book",
  starts: ["2026-12-30T10:00:00Z", "2026-12-30T11:00:00Z"],
  states: [],
  ...more,
});
const two = [clinic("A"), clinic("B", { feePaise: 70000, starts: ["2026-12-31T04:30:00Z"] })];
const show = (clinics: BookingClinic[], { online = false } = {}) =>
  renderWithIntl(
    <VisitProvider doctor="DOC-ABCDEF" clinics={clinics} online={online} now={NOW}>
      <BookingPanel />
      <ClinicBookButton clinic="CLN-BBBBBB" name="Clinic B" />
      <BookingBar />
    </VisitProvider>,
  );
const panel = () => within(screen.getByRole("region", { name: "Book a visit" }));
const pick = (name: RegExp) => fireEvent.click(panel().getByRole("radio", { name }));
const press = async (name: string | RegExp) => {
  await act(async () => fireEvent.click(panel().getByRole("button", { name })));
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.state = "signed_in";
  check.mockResolvedValue({ result: "free" });
});

describe("booking panel (DP3)", () => {
  it("opens on the clinic with the soonest time; another clinic brings its fee, days and times", () => {
    show(two, { online: true });
    expect(panel().getByRole("radio", { name: /^3:30\sPM$/ })).not.toBeChecked();
    expect(panel().getByText("Pay ₹500 at the clinic")).toBeInTheDocument();
    fireEvent.change(panel().getByLabelText("Select clinic"), { target: { value: "CLN-BBBBBB" } });
    expect(panel().getByText("Pay ₹700 at the clinic")).toBeInTheDocument();
    expect(panel().getByRole("radio", { name: /^Thursday/ })).toBeChecked();
    expect(panel().getByRole("radio", { name: /^10:00\sAM$/ })).toBeInTheDocument();
    expect(panel().queryByRole("radio", { name: /^3:30\sPM$/ })).toBeNull();
    expect(panel().getByText("Coming soon")).toBeInTheDocument();
  });

  it("Choose a time, then Book with the day and time; signed in goes on to booking", async () => {
    show([clinic("A")]);
    await press("Choose a time");
    expect(check).not.toHaveBeenCalled();
    expect(panel().getByRole("alert")).toHaveTextContent("Choose a time to continue.");
    pick(/^3:30\sPM$/);
    expect(panel().queryByRole("alert")).toBeNull();
    await press(/^Book Wed.*30.*, 3:30\sPM$/);
    expect(check).toHaveBeenCalledExactlyOnceWith({
      clinicReference: "CLN-AAAAAA",
      doctorReference: "DOC-ABCDEF",
      startsAt: "2026-12-30T10:00:00Z",
      expectedFeePaise: 50000,
    });
    expect(push).toHaveBeenCalledWith("/book/CLN-AAAAAA/DOC-ABCDEF?date=2026-12-30&time=15%3A30");
  });

  it("signed out: the sign-in drawer, with the way back to the same time", async () => {
    auth.state = "signed_out";
    show([clinic("A")]);
    pick(/^3:30\sPM$/);
    await press(/^Book Wed/);
    expect(openPanel).toHaveBeenCalledWith({
      next: "/book/CLN-AAAAAA/DOC-ABCDEF?date=2026-12-30&time=15%3A30",
      step: "start",
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("just taken: says which time, shows the fresh ones, keeps the day and chooses nothing", async () => {
    check.mockResolvedValue({
      result: "taken",
      fresh: { starts: ["2026-12-30T11:00:00Z"], states: [], feePaise: 50000 },
    });
    show([clinic("A")], { online: true });
    pick(/^3:30\sPM$/);
    await press(/^Book Wed/);
    expect(panel().getByRole("alert")).toHaveTextContent(
      /3:30\sPM was just taken\. Choose another time\./,
    );
    expect(panel().queryByRole("radio", { name: /^3:30\sPM$/ })).toBeNull();
    expect(panel().getByRole("radio", { name: /^Today, Wednesday/ })).toBeChecked();
    expect(panel().getByRole("radio", { name: /^4:30\sPM$/ })).not.toBeChecked();
    expect(panel().getByRole("button", { name: "Choose a time" })).toBeInTheDocument();
    expect(panel().getByText("Online consult")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("a tap on another time while Book is asking changes nothing", async () => {
    let answer!: (r: unknown) => void;
    check.mockReturnValue(new Promise((r) => (answer = r)));
    show([clinic("A")]);
    pick(/^3:30\sPM$/);
    await press(/^Book Wed/);
    pick(/^4:30\sPM$/);
    expect(panel().getByRole("radio", { name: /^3:30\sPM$/ })).toBeChecked();
    await act(async () => answer({ result: "free" }));
    expect(push).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("time=15%3A30"));
  });

  it("a changed fee is shown before anything goes on; the time stays", async () => {
    check.mockResolvedValueOnce({
      result: "changed",
      fresh: { starts: ["2026-12-30T10:00:00Z"], states: [], feePaise: 60000 },
    });
    show([clinic("A")]);
    pick(/^3:30\sPM$/);
    await press(/^Book Wed/);
    expect(panel().getByRole("alert")).toHaveTextContent("The fee is now ₹600.");
    expect(push).not.toHaveBeenCalled();
    await press(/^Book Wed/);
    expect(check).toHaveBeenLastCalledWith(expect.objectContaining({ expectedFeePaise: 60000 }));
    expect(push).toHaveBeenCalledOnce();
  });

  it.each([
    ["failed", "We could not check this time."],
    ["limited", "Too many tries in a short time."],
    ["offline", "We could not check this time."],
  ])("%s: the choice stays and can be sent again", async (result, text) => {
    if (result === "offline") check.mockRejectedValueOnce(new Error("offline"));
    else check.mockResolvedValueOnce({ result });
    show([clinic("A")]);
    pick(/^3:30\sPM$/);
    await press(/^Book Wed/);
    expect(panel().getByRole("alert")).toHaveTextContent(text);
    expect(panel().getByRole("radio", { name: /^3:30\sPM$/ })).toBeChecked();
    await press(/^Book Wed/);
    expect(push).toHaveBeenCalledOnce();
  });

  it("stopped taking bookings meanwhile: says so and points to the clinic", async () => {
    check.mockResolvedValue({ result: "not_bookable" });
    show([clinic("A")]);
    pick(/^3:30\sPM$/);
    await press(/^Book Wed/);
    expect(panel().getByText(/not taking bookings here right now/)).toBeInTheDocument();
    expect(panel().queryByRole("radio")).toBeNull();
    expect(panel().getByRole("link", { name: "See clinic contact details" })).toBeInTheDocument();
  });

  it("no free time in two weeks: says so instead of an empty calendar", () => {
    show([clinic("A", { starts: [] })]);
    expect(panel().getByText("No free times in the next 14 days")).toBeInTheDocument();
    expect(panel().queryByRole("radio")).toBeNull();
  });

  it("a day without times has one button, and the cancelling rule shows only when it is configured", () => {
    show([clinic("A", { cancelMinutes: 120, states: [{ date: "2027-01-03", state: "closed" }] })]);
    expect(panel().getByText(/Cancel up to 2 hours before/)).toBeInTheDocument();
    pick(/^Sunday 3 January, closed$/);
    expect(panel().queryByRole("button", { name: "Choose a time" })).toBeNull();
    fireEvent.click(panel().getByRole("button", { name: "Next available: Wed 30 Dec, 3:30 PM" }));
    expect(panel().getByRole("button", { name: "Book Wed 30 Dec, 3:30 PM" })).toBeInTheDocument();
  });

  it.each(["booking_closed", "not_taking", "clinic_closed", "none"] as const)(
    "%s: says why, points to the clinic, and has no way to book",
    (action) => {
      show([clinic("A", { action, starts: [] })]);
      expect(panel().queryByRole("button")).toBeNull();
      expect(panel().getByRole("link", { name: "See clinic contact details" })).toHaveAttribute(
        "href",
        "/clinics/CLN-AAAAAA",
      );
    },
  );

  it("an online-only doctor: nothing to book yet", () => {
    show([], { online: true });
    expect(panel().getByText(/consults online only/)).toBeInTheDocument();
    expect(panel().queryByRole("button")).toBeNull();
  });
});

describe("phones (DP3)", () => {
  it("the bar opens the sheet with the same choice; closing gives the focus back", async () => {
    const { unmount } = show([clinic("A")]);
    expect(document.documentElement.dataset.actionBar).toBe("on");
    const opener = screen.getByRole("button", { name: "Book visit" });
    opener.focus();
    fireEvent.click(opener);
    const sheet = within(screen.getByRole("dialog", { name: "Book a visit" }));
    fireEvent.click(sheet.getByRole("radio", { name: /^3:30\sPM$/ }));
    expect(sheet.getByRole("button", { name: /^Book Wed/ })).toBeInTheDocument();
    fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(opener).toHaveFocus());
    expect(panel().getByRole("radio", { name: /^3:30\sPM$/ })).toBeChecked();
    unmount();
    expect(document.documentElement.dataset.actionBar).toBeUndefined();
  });
  it("a clinic's own button opens the sheet on that clinic", () => {
    show(two);
    fireEvent.click(screen.getByRole("button", { name: "Book a visit: Clinic B" }));
    const sheet = within(screen.getByRole("dialog", { name: "Book a visit" }));
    expect(sheet.getByLabelText("Select clinic")).toHaveValue("CLN-BBBBBB");
    expect(sheet.getByText("Pay ₹700 at the clinic")).toBeInTheDocument();
  });
  it("nothing to book: no bar", () => {
    show([clinic("A", { action: "not_taking", starts: [] })]);
    expect(screen.queryByRole("button", { name: "Book visit" })).toBeNull();
  });
});

describe("small parts (DP2)", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("share: the phone's sheet when there is one, else the link is copied", async () => {
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    const { unmount } = renderWithIntl(<ShareButton name="Dr Test" />);
    fireEvent.click(screen.getByRole("button", { name: "Share this profile" }));
    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(writeText).not.toHaveBeenCalled();
    unmount();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderWithIntl(<ShareButton name="Dr Test" />);
    fireEvent.click(screen.getByRole("button", { name: "Share this profile" }));
    expect(await screen.findByText("Link copied")).toBeInTheDocument();
  });
  it("a photo that fails to load falls back to the initials", () => {
    const { container } = renderWithIntl(
      <DoctorPhoto reference="DOC-ABCDEF" photo="abcd1234" name="Dr Asha Verma" alt="Photo" />,
    );
    const img = screen.getByAltText("Photo");
    expect(img).toHaveAttribute("src", "/api/directory/doctor-photo/DOC-ABCDEF?v=abcd1234");
    fireEvent.error(img);
    expect(container).toHaveTextContent("AV");
  });
  it("What we check explains both labels and promises no outcome", () => {
    renderWithIntl(<CheckDialog />);
    fireEvent.click(screen.getByRole("button", { name: "What we check" }));
    const dialog = screen.getByRole("dialog", { name: "What we check" });
    expect(dialog).toHaveTextContent("A-CureXpress Verified");
    expect(dialog).toHaveTextContent("Registered Doctor");
    expect(dialog).toHaveTextContent(/not a guarantee|Neither label is a guarantee/i);
  });
  it("timings open and close from one button", () => {
    renderWithIntl(
      <ClinicTimings name="Clinic A" actions={null}>
        Table
      </ClinicTimings>,
    );
    const button = screen.getByRole("button", { name: "See all timings: Clinic A" });
    expect(screen.getByText("Table")).not.toBeVisible();
    fireEvent.click(button);
    expect(screen.getByText("Table")).toBeVisible();
    expect(button).toHaveAttribute("aria-expanded", "true");
  });
});

import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import type { CardAction, CardDoctor } from "./card";
import { OpenChip } from "./chips";
import { DayDots } from "./day-dots";
import { ClinicDoctorCard } from "./doctor-card";
import { HoursTable } from "./hours-table";
import type { OpenState, Week } from "./time";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** UI-P1 §6: the shared clinic pieces. Synthetic data. */
const week: Week = {
  "1": [
    ["09:00", "12:00"],
    ["17:00", "20:00"],
  ],
  "3": [["09:00", "12:00"]],
};
const doctor = (over: Partial<CardDoctor> = {}): CardDoctor => ({
  reference: "DOC-AAAAAA",
  name: "Dr Asha Test",
  verified: true,
  speciality: "Cardiology",
  qualifications: "MBBS, MD",
  years: 12,
  languages: ["English", "Hindi"],
  feePaise: 50000,
  week,
  next: { date: "2026-12-28", offset: 0, interval: ["09:00", "12:00"] },
  action: "book",
  ...over,
});
const card = (over: Partial<CardDoctor> = {}, tel: string | null = "tel:+919811100009") =>
  renderWithIntl(
    <ClinicDoctorCard doctor={doctor(over)} clinicReference="CLN-AAAAAA" tel={tel} today="1" />,
  );

describe("ClinicDoctorCard", () => {
  it("book: one Book button, pay at the clinic, the usual timing", () => {
    card();
    expect(screen.getByRole("link", { name: /^Book a visit/ })).toHaveAttribute(
      "href",
      "/book/CLN-AAAAAA/DOC-AAAAAA",
    );
    expect(screen.getByText("₹500")).toBeInTheDocument();
    expect(screen.getByText("Pay at the clinic")).toBeInTheDocument();
    expect(screen.getByText("Cardiology · MBBS, MD · 12 years experience")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Call the clinic/ })).toBeNull();
  });
  it.each([
    ["booking_closed", "Booking is not open yet."],
    ["not_taking", "Not taking bookings here right now."],
    ["clinic_closed", "The clinic is temporarily closed."],
  ] as [CardAction, string][])("%s: a reason and Call, never Book", (action, reason) => {
    card({ action });
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Call the clinic to book" })).toHaveAttribute(
      "href",
      "tel:+919811100009",
    );
    expect(screen.queryByRole("link", { name: /^Book a visit/ })).toBeNull();
  });
  it("no phone: the reason stays, without a Call button", () => {
    card({ action: "booking_closed" }, null);
    expect(screen.getByText("Booking is not open yet.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Call/ })).toBeNull();
  });
  it("no timings: says so, only View profile", () => {
    card({ action: "none", week: null, next: null, feePaise: null });
    expect(screen.getByText("Timings not listed yet.")).toBeInTheDocument();
    expect(screen.getByText("Fee not listed")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Book a visit|Call/ })).toBeNull();
    expect(screen.getByRole("link", { name: /^View profile/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /timings/ })).toBeNull();
  });
  it("Verified and Registered keep their own badges", () => {
    const { unmount } = card();
    expect(screen.getByText("A-CureXpress Verified")).toBeInTheDocument();
    unmount();
    card({ verified: false });
    expect(screen.getByText("Registered Doctor")).toBeInTheDocument();
    expect(screen.queryByText("A-CureXpress Verified")).toBeNull();
  });
  it("initials skip the title", () => {
    card();
    expect(screen.getByText("AT")).toBeInTheDocument();
  });
  it("full timings open in place", () => {
    card();
    const button = screen.getByRole("button", { name: /^See full timings/ });
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).toBeVisible();
    expect(screen.getAllByText("Not at this clinic")).toHaveLength(5);
  });
});

describe("DayDots", () => {
  it("names the days for screen readers", () => {
    const { rerender } = renderWithIntl(<DayDots week={week} />);
    expect(screen.getByRole("img", { name: "Days: Monday, Wednesday" })).toBeInTheDocument();
    rerender(<span />);
  });
  it("every day, in Hindi", () => {
    const all = Object.fromEntries([..."1234567"].map((d) => [d, [["09:00", "10:00"]]])) as Week;
    renderWithIntl(<DayDots week={all} />, { locale: "hi" });
    expect(screen.getByRole("img", { name: "हर दिन" })).toBeInTheDocument();
  });
});

describe("HoursTable", () => {
  it("12-hour times, today named, closed days worded", () => {
    renderWithIntl(<HoursTable week={week} today="1" emptyLabel="Closed" />);
    const monday = screen.getByText("Monday").closest("div")!;
    expect(within(monday).getByText("Today")).toBeInTheDocument();
    expect(within(monday).getByText(/9:00\sAM – 12:00\sPM/)).toBeInTheDocument();
    expect(within(monday).getByText(/5:00\sPM – 8:00\sPM/)).toBeInTheDocument();
    expect(screen.getAllByText("Closed")).toHaveLength(5);
  });
  it("around the clock", () => {
    renderWithIntl(
      <HoursTable week={{ "1": [["00:00", "24:00"]] }} today="2" emptyLabel="Closed" />,
    );
    expect(screen.getByText("Open 24 hours")).toBeInTheDocument();
  });
});

describe("OpenChip", () => {
  it.each([
    [{ kind: "open", closesAt: "21:00" }, /^Open now, closes 9:00\sPM$/],
    [{ kind: "open", closesAt: null }, /^Open now$/],
    [{ kind: "closing_soon", closesAt: "21:00" }, /^Closes soon, at 9:00\sPM$/],
    [{ kind: "closed", opensAt: null }, /^Closed now$/],
    [
      { kind: "closed", opensAt: { date: "2026-12-29", offset: 1, time: "09:00" } },
      /^Closed now, opens tomorrow 9:00\sAM$/,
    ],
  ] as [OpenState, RegExp][])("%j", (state, text) => {
    renderWithIntl(<OpenChip state={state} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
  it("shows nothing when the hours are not listed", () => {
    const { container } = renderWithIntl(<OpenChip state={{ kind: "unknown" }} />);
    expect(container.textContent).toBe("");
  });
});

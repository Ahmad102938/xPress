import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import type { PatientAppointmentDetail } from "../data";
import { Confirmation } from "./confirmation";
import { bookedView } from "./confirmed";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** UI-P1 §8, D5: the confirmation. Synthetic data. */
const visit: PatientAppointmentDetail = {
  id: "6f0c5a3e-1111-4222-8333-444455556666",
  reference: "APT-TEST2345",
  patientName: "Mina Test",
  doctor: { reference: "DOC-AAAAAA", name: "Dr Asha Test", speciality: "Cardiology" },
  clinic: {
    reference: "CLN-AAAAAA",
    name: "Test Clinic",
    address: "Main Road, Bhopal",
    listed: true,
    logo: null,
  },
  startsAt: "2026-12-29T04:30:00Z",
  endsAt: "2026-12-29T05:00:00Z",
  feePaise: 50000,
  discountPaise: 0,
  toPayPaise: 50000,
  offer: null,
  status: "confirmed",
  cancelledSide: null,
  cancelCode: null,
  canCancel: true,
  canReschedule: true,
  createdAt: "2026-12-28T04:30:00Z",
  directions: null,
  phase: "ahead",
  history: [{ event: "booked", at: "2026-12-28T04:30:00Z", side: "patient" }],
};
const here = { clinic: "CLN-AAAAAA", doctor: "DOC-AAAAAA" };

describe("bookedView", () => {
  it("confirms only a booked visit still ahead that this address names", () => {
    expect(bookedView(visit, here)).toBe("confirmation");
    for (const status of ["checked_in", "completed", "no_show", "cancelled"] as const)
      expect(bookedView({ ...visit, status }, here), status).toBe("appointment");
    for (const phase of ["awaiting", "unrecorded", "closed"] as const)
      expect(bookedView({ ...visit, phase }, here), phase).toBe("appointment");
    expect(bookedView(visit, { ...here, clinic: "CLN-BBBBBB" })).toBe("appointment");
    expect(bookedView(visit, { ...here, doctor: "DOC-BBBBBB" })).toBe("appointment");
  });
  it("never confirms another account's visit or a failed read", () => {
    expect(bookedView("not_found", here)).toBe("missing");
    expect(bookedView(null, here)).toBe("unavailable");
  });
});

describe("Confirmation", () => {
  const show = (over: Partial<React.ComponentProps<typeof Confirmation>> = {}) =>
    renderWithIntl(
      <Confirmation
        visit={visit}
        phone="+919811100009"
        instructions="Bring earlier reports."
        {...over}
      />,
    );

  it("shows the visit as the database has it, and what to do next", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Your visit is booked" })).toHaveFocus();
    for (const text of [
      "APT-TEST2345",
      "Booked",
      "Mina Test",
      "Main Road, Bhopal",
      "Pay ₹500 at the clinic",
      "Bring earlier reports.",
    ])
      expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByText(/29.*10:00\sAM IST$/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See my appointments" })).toHaveAttribute(
      "href",
      "/appointments",
    );
    expect(screen.getByRole("link", { name: /^Get directions/ })).toHaveAttribute(
      "href",
      expect.stringContaining("destination=Main%20Road"),
    );
    expect(screen.getByRole("link", { name: /^Call the clinic/ })).toHaveAttribute(
      "href",
      "tel:+919811100009",
    );
    expect(screen.getByRole("link", { name: "Change the time or cancel" })).toHaveAttribute(
      "href",
      `/appointments/${visit.id}`,
    );
  });

  it("leaves out what is not there: phone, instructions, changing", () => {
    show({
      phone: undefined,
      instructions: undefined,
      visit: { ...visit, canCancel: false, canReschedule: false },
    });
    expect(screen.queryByRole("link", { name: /^Call/ })).toBeNull();
    expect(screen.queryByText("Instructions from the clinic")).toBeNull();
    expect(screen.queryByRole("link", { name: "Change the time or cancel" })).toBeNull();
  });

  it("a moved visit says so, in Hindi too", () => {
    const moved: PatientAppointmentDetail = {
      ...visit,
      history: [{ event: "rescheduled", at: visit.createdAt, side: "patient" }],
    };
    const { unmount } = show({ visit: moved });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Your visit has been moved",
    );
    unmount();
    renderWithIntl(<Confirmation visit={moved} phone={undefined} instructions={undefined} />, {
      locale: "hi",
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/[\u0900-\u097F]/);
    expect(screen.getByText("क्लिनिक पर ₹500 का भुगतान करें")).toBeInTheDocument();
  });
  it("shows what HCQ takes off and what is left to pay", () => {
    show({
      visit: {
        ...visit,
        discountPaise: 10000,
        toPayPaise: 40000,
        offer: { titleEn: "Test 100 off", titleHi: "Test 100 off (hi)" },
      },
    });
    expect(screen.getByText("Test 100 off")).toBeInTheDocument();
    expect(screen.getByText("−₹100")).toBeInTheDocument();
    expect(screen.getByText("Pay ₹400 at the clinic")).toBeInTheDocument();
  });
});

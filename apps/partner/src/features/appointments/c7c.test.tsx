import { act, fireEvent, screen, within } from "@testing-library/react";
import { FeedbackProvider } from "@acurexpress/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { visitReference } from "@/features/portal-shell/top-bar";
import { AppointmentDetail, VisitNotAvailable } from "./appointment-detail";
import { AppointmentRows } from "./appointment-rows";
import {
  parseAppointmentDetail,
  parseAppointmentList,
  parseStatementDetail,
  type AppointmentDetail as Detail,
} from "./data";
import {
  appointmentHref,
  appointmentListHref,
  normaliseReference,
  parseFrom,
  parseView,
  shiftDay,
} from "./links";
import { setAppointmentStatus } from "./actions";
import { MarkNoticesRead } from "./mark-notices-read";

const h = vi.hoisted(() => ({ refresh: vi.fn(), mark: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ refresh: h.refresh }),
  usePathname: () => "/w/x/clinic/appointments",
}));
vi.mock("./actions", () => ({ setAppointmentStatus: vi.fn(), markAppointmentNoticesRead: h.mark }));

const WS = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const NOTICE = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function raw(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-2222-4333-8444-555555555555",
    reference: "APT-ABCD2345",
    patient_name: "Test Patient One",
    patient_phone: "+919800000001",
    doctor: { reference: "DOC-ABC234", name: "Dr Test", speciality: "Paediatrics" },
    clinic: {
      reference: "CLN-ABC234",
      name: "Test Clinic",
      address: "12 Test Street, Bhopal, 462001",
    },
    starts_at: "2026-12-27T05:30:00Z",
    ends_at: "2026-12-27T06:00:00Z",
    fee_paise: 60000,
    status: "confirmed",
    cancelled_side: null,
    cancel_code: null,
    needs_attention: false,
    can_check_in: false,
    can_complete: false,
    can_no_show: false,
    can_cancel: true,
    created_on: "2026-12-26",
    payment_mode: "pay_at_clinic",
    role: "owner",
    history: [
      { event: "booked", on: "2026-12-26", at: null, side: "patient", code: null },
      {
        event: "checked_in",
        on: "2026-12-27",
        at: "2026-12-27T05:25:00Z",
        side: "clinic",
        code: null,
      },
      { event: "deleted_everything", on: null, at: null, side: "hcq", code: null },
    ],
    unread_notice_ids: [NOTICE, "not-a-uuid"],
    ...overrides,
  };
}

describe("links (one builder for rows, Back and notices)", () => {
  it("builds clinic and doctor paths, carrying the view and week", () => {
    expect(appointmentHref(WS, "clinic", "APT-ABCD2345")).toBe(
      `/w/${WS}/clinic/appointments/APT-ABCD2345`,
    );
    expect(appointmentHref(WS, "doctor", "APT-ABCD2345", "past")).toBe(
      `/w/${WS}/doctor/consultations/APT-ABCD2345?view=past`,
    );
    expect(appointmentListHref(WS, "clinic", "upcoming", "2027-01-03")).toBe(
      `/w/${WS}/clinic/appointments?from=2027-01-03`,
    );
    expect(appointmentListHref(WS, "clinic", "cancelled", "2027-01-03")).toBe(
      `/w/${WS}/clinic/appointments?view=cancelled`,
    );
  });
  it("normalises references and rejects anything that can never be a visit", () => {
    expect(normaliseReference(" apt-abcd2345 ")).toBe("APT-ABCD2345");
    expect(normaliseReference("APT-ABCD234")).toBeNull();
    expect(normaliseReference("APT-ABCD2341")).toBeNull(); // 1 is not in the reference alphabet
    expect(normaliseReference("../../shop")).toBeNull();
  });
  it("falls back to Upcoming for unknown views and ignores a week outside Upcoming", () => {
    expect(parseView("everything")).toBe("upcoming");
    expect(parseView("past")).toBe("past");
    expect(parseFrom("2027-01-03", "upcoming")).toBe("2027-01-03");
    expect(parseFrom("2027-01-03", "past")).toBeNull();
    expect(parseFrom("tomorrow", "upcoming")).toBeNull();
    expect(shiftDay("2026-12-29", 7)).toBe("2027-01-05");
  });
  it("finds the reference crumb only under the list path", () => {
    expect(visitReference("clinic/appointments/APT-ABCD2345", "clinic/appointments")).toBe(
      "APT-ABCD2345",
    );
    expect(visitReference("clinic/appointments", "clinic/appointments")).toBeNull();
    expect(visitReference("clinic/appointments/whatever", "clinic/appointments")).toBeNull();
  });
});

describe("parsers fail closed", () => {
  it("keeps only allow-listed history events and real notice ids", () => {
    const d = parseAppointmentDetail(raw());
    expect(d?.history.map((e) => e.event)).toEqual(["booked", "checked_in"]);
    expect(d?.unreadNoticeIds).toEqual([NOTICE]);
    expect(d?.doctorSpeciality).toBe("Paediatrics");
    expect(d?.clinicAddress).toBe("12 Test Street, Bhopal, 462001");
  });
  it("rejects a detail without a known role, and a list with an unknown view", () => {
    expect(parseAppointmentDetail(raw({ role: "admin" }))).toBeNull();
    expect(parseAppointmentList({ view: "all", role: "owner", rows: [] })).toBeNull();
    expect(
      parseAppointmentList({ view: "past", role: "clinic_staff", rows: [raw()] })?.rows,
    ).toHaveLength(1);
  });
});

describe("AppointmentRows", () => {
  it("one link per visit, no buttons, grouped under Today/Tomorrow", () => {
    const rows = parseAppointmentList({
      view: "upcoming",
      role: "owner",
      rows: [raw(), raw({ id: "22222222-2222-4333-8444-555555555555", reference: "APT-EFGH2345" })],
    })!.rows;
    renderWithIntl(
      <AppointmentRows
        workspaceId={WS}
        side="clinic"
        view="upcoming"
        from={null}
        today="2026-12-26"
        rows={rows}
      />,
    );
    expect(screen.getByRole("heading", { name: "Tomorrow" })).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", `/w/${WS}/clinic/appointments/APT-ABCD2345`);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(links[0]).toHaveTextContent("Dr Test");
  });
  it("an empty view says which view is empty", () => {
    renderWithIntl(
      <AppointmentRows
        workspaceId={WS}
        side="doctor"
        view="past"
        from={null}
        today="2026-12-26"
        rows={[]}
      />,
    );
    expect(screen.getByText("No visits in the last 30 days.")).toBeInTheDocument();
  });
});

describe("AppointmentDetail", () => {
  beforeEach(() => {
    h.mark.mockClear();
    h.refresh.mockClear();
  });
  const visit = (o: Record<string, unknown> = {}) => parseAppointmentDetail(raw(o)) as Detail;

  it("shows every section and labels history from the clinic's point of view", async () => {
    await act(async () => {
      renderWithIntl(
        <AppointmentDetail
          workspaceId={WS}
          side="clinic"
          view="past"
          from={null}
          visit={visit()}
        />,
      );
    });
    expect(screen.getByRole("heading", { level: 1, name: "Test Patient One" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to appointments/ })).toHaveAttribute(
      "href",
      `/w/${WS}/clinic/appointments?view=past`,
    );
    const doctor = screen.getByRole("link", { name: "Dr Test" });
    expect(doctor.getAttribute("href")).toMatch(/\/clinic\/doctors$/);
    expect(doctor.parentElement).toHaveTextContent("Dr Test · Paediatrics");
    expect(screen.getByRole("link", { name: /\+919800000001/ })).toHaveAttribute(
      "href",
      "tel:+919800000001",
    );
    expect(screen.getByText("Pay at the clinic")).toBeInTheDocument();
    const history = screen.getByRole("region", { name: "What happened" });
    expect(within(history).getByText("by the patient")).toBeInTheDocument();
    expect(within(history).getByText("by your clinic")).toBeInTheDocument();
  });

  it("the doctor sees the clinic's address and 'by the clinic'", async () => {
    await act(async () => {
      renderWithIntl(
        <AppointmentDetail
          workspaceId={WS}
          side="doctor"
          view="upcoming"
          from={null}
          visit={visit()}
        />,
      );
    });
    expect(screen.getByText("12 Test Street, Bhopal, 462001")).toBeInTheDocument();
    expect(screen.getByText("by the clinic")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to appointments/ })).toHaveAttribute(
      "href",
      `/w/${WS}/doctor/consultations`,
    );
  });

  it("actions come only from the database's can_* keys", async () => {
    await act(async () => {
      renderWithIntl(
        <AppointmentDetail
          workspaceId={WS}
          side="clinic"
          view="upcoming"
          from={null}
          visit={visit({ can_cancel: false, can_check_in: true })}
        />,
      );
    });
    expect(screen.getByRole("button", { name: "Arrived" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel visit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Completed" })).toBeNull();
  });

  it("hides the phone outside the phone window and says why", async () => {
    await act(async () => {
      renderWithIntl(
        <AppointmentDetail
          workspaceId={WS}
          side="clinic"
          view="past"
          from={null}
          visit={visit({ patient_phone: null })}
        />,
      );
    });
    expect(
      screen.getByText("The patient's phone is shown only for recent visits."),
    ).toBeInTheDocument();
  });

  it("marks the visit's unread notices read once, then refreshes", async () => {
    await act(async () => {
      renderWithIntl(<MarkNoticesRead workspaceId={WS} ids={[NOTICE]} />);
    });
    expect(h.mark).toHaveBeenCalledTimes(1);
    expect(h.mark).toHaveBeenCalledWith({ workspaceId: WS, ids: [NOTICE] });
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not mark anything when there are no unread notices", async () => {
    await act(async () => {
      renderWithIntl(
        <AppointmentDetail
          workspaceId={WS}
          side="clinic"
          view="upcoming"
          from={null}
          visit={visit({ unread_notice_ids: [] })}
        />,
      );
    });
    expect(h.mark).not.toHaveBeenCalled();
  });

  it("a visit the caller cannot open shows the in-shell message with a way back", () => {
    renderWithIntl(<VisitNotAvailable workspaceId={WS} side="clinic" />);
    expect(
      screen.getByRole("heading", { name: "This visit is not available" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to appointments/ })).toHaveAttribute(
      "href",
      `/w/${WS}/clinic/appointments`,
    );
  });
});

describe("OF1: reduced price and corrections", () => {
  const detail = (over: Record<string, unknown>) => parseAppointmentDetail(raw(over))!;
  const show = (side: "clinic" | "doctor", over: Record<string, unknown>) =>
    renderWithIntl(
      <FeedbackProvider>
        <AppointmentDetail
          workspaceId={WS}
          side={side}
          view="upcoming"
          from={null}
          visit={detail({ unread_notice_ids: [], ...over })}
        />
      </FeedbackProvider>,
    );
  const offer = { discount_paise: 10000, to_pay_paise: 50000 };

  it("tells the front desk the amount to collect, and the doctor that the fee stays", () => {
    const { unmount } = show("clinic", offer);
    expect(screen.getByText("Collect from the patient").nextSibling).toHaveTextContent("₹500");
    expect(screen.getByText(/HCQ repays this to your clinic/)).toBeVisible();
    unmount();
    show("doctor", offer);
    expect(screen.getByText("Patient pays at the clinic").nextSibling).toHaveTextContent("₹500");
    expect(screen.getByText(/Your fee does not change/)).toBeVisible();
  });
  it("shows no offer lines without a discount, and nothing to collect once cancelled", () => {
    const { unmount } = show("clinic", {});
    expect(screen.queryByText("HCQ offer")).toBeNull();
    unmount();
    show("clinic", { ...offer, status: "cancelled", can_cancel: false });
    expect(screen.queryByText("Collect from the patient")).toBeNull();
  });
  it("an older database without the new keys means the full fee", () => {
    expect(detail({})).toMatchObject({ discountPaise: 0, toPayPaise: 60000 });
    expect(detail({}).can.correct).toBe(false);
  });
  it("only the clinic can correct an outcome, after a confirmation", async () => {
    const done = { status: "no_show", can_cancel: false, can_correct: true };
    const { unmount } = show("doctor", done);
    expect(screen.queryByRole("button", { name: "Change to completed" })).toBeNull();
    unmount();
    vi.mocked(setAppointmentStatus).mockResolvedValueOnce({ ok: true });
    show("clinic", done);
    fireEvent.click(screen.getByRole("button", { name: "Change to completed" }));
    expect(setAppointmentStatus).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "Change to completed",
        }),
      );
    });
    expect(setAppointmentStatus).toHaveBeenCalledWith("clinic", {
      workspaceId: WS,
      id: "11111111-2222-4333-8444-555555555555",
      status: "completed",
      code: null,
    });
  });
  it("reads who owes whom; an unknown direction never says HCQ pays", () => {
    const s = { id: "s1", week_start: "2026-12-21", amount_due_paise: 100 };
    expect(parseStatementDetail({ ...s, due_to: "partner" })?.dueTo).toBe("partner");
    expect(parseStatementDetail({ ...s, due_to: "nobody" })?.dueTo).toBe("hcq");
    expect(parseStatementDetail({ week_start: "2026-12-21" })).toBeNull();
  });
});

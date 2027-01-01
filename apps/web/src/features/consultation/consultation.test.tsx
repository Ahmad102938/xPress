import type { ReactNode } from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ConsultationClient, ConsultationState } from "@acurexpress/api-contract";
import { renderWithIntl } from "@/test/render";
import { ConsultationRoom } from "./consultation-room";
import { orderConsultations } from "./consultation-section";

vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(), getFormatter: vi.fn() }));
// The call itself needs a browser with a camera; packages/video tests its rules.
vi.mock("next/dynamic", () => ({
  default:
    () =>
    ({
      peerName,
      children,
      onLeave,
    }: {
      peerName: string;
      children?: ReactNode;
      onLeave: () => void;
    }) => (
      <div>
        call with {peerName}
        <button onClick={onLeave}>Leave</button>
        {children}
      </div>
    ),
}));
const state = (over: Partial<ConsultationState> = {}): ConsultationState => ({
  id: "3b0f2c1e-6a53-4f0e-9a55-0d7d3c1f2a10",
  reference: "APT-AAAA2222",
  startsAt: "2027-01-05T04:30:00Z",
  endsAt: "2027-01-05T05:00:00Z",
  opensAt: "2027-01-05T04:20:00Z",
  closesAt: "2027-01-05T05:15:00Z",
  serverNow: "2027-01-05T04:31:00Z",
  status: "scheduled",
  result: null,
  blocked: null,
  doctor: { reference: "DOC-TEST", name: "Dr Test", speciality: null },
  patientName: "Test Patient",
  patientWaiting: false,
  admitted: false,
  canEnd: false,
  ...over,
});
const ok = <T,>(data: T) => vi.fn(async () => ({ ok: true as const, data }));
const READY = { state: "ready" as const, url: "wss://x", token: "t", expiresAt: "z" };
const client = (over: Partial<Record<keyof ConsultationClient, unknown>> = {}) =>
  ({
    state: ok(state()),
    join: ok({ state: "waiting" }),
    checkIn: ok({ ended: false }),
    admit: ok({ ok: true }),
    end: ok({ ok: true }),
    messages: ok({ messages: [] }),
    ...over,
  }) as unknown as ConsultationClient;

const button = (name: string) => screen.getByRole("button", { name });

describe("the patient's consultation", () => {
  it("keeps the patient out of the call until the doctor admits", async () => {
    renderWithIntl(<ConsultationRoom initial={state()} client={client()} />);
    expect(screen.getByText(/In an emergency, call 112/)).toBeVisible();
    fireEvent.click(button("Join waiting room"));
    expect(await screen.findByText("You are in the waiting room")).toBeVisible();
    expect(screen.getByText(/Dr Test will let you in soon/)).toBeVisible();
    expect(screen.queryByText(/call with/)).not.toBeInTheDocument();
    expect(screen.getByText("The doctor lets you in").closest("li")).toHaveAttribute(
      "aria-current",
      "step",
    );
    fireEvent.click(button("Leave waiting room"));
    expect(button("Rejoin")).toBeEnabled();
  });
  it("shows the saved messages after the call, and no empty box without any", async () => {
    const messages = ok({
      messages: [
        { seq: 1, from: "doctor", body: "Drink water", sentAt: "2027-01-05T04:40:00Z" },
        { seq: 2, from: "patient", body: "Thank you", sentAt: "2027-01-05T04:41:00Z" },
      ],
    });
    const ended = state({ status: "ended" });
    const { unmount } = renderWithIntl(
      <ConsultationRoom initial={ended} client={client({ messages })} />,
    );
    expect(await screen.findByText("Drink water")).toBeVisible();
    expect(screen.getByText("Thank you")).toBeVisible();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    unmount();
    renderWithIntl(<ConsultationRoom initial={ended} client={client()} />);
    expect(screen.queryByText("Messages from this consultation")).not.toBeInTheDocument();
  });
  it("opens the call once admitted; leaving offers to come back and never ends it", async () => {
    const c = client({ join: ok(READY) });
    renderWithIntl(<ConsultationRoom initial={state()} client={c} />);
    fireEvent.click(button("Join waiting room"));
    expect(await screen.findByText(/call with Dr Test/)).toBeVisible();
    fireEvent.click(button("Leave"));
    expect(button("Rejoin")).toBeEnabled();
    expect(c.end).not.toHaveBeenCalled();
  });
  it("says when the waiting room opens", () => {
    renderWithIntl(
      <ConsultationRoom initial={state({ blocked: "too_early" })} client={client()} />,
    );
    expect(screen.getByText(/opens at 9:50/)).toBeVisible();
    expect(button("Join waiting room")).toBeDisabled();
  });
  it("explains a refusal in words", async () => {
    const join = vi.fn(async () => ({ ok: false, error: "doctor_unavailable" }));
    renderWithIntl(<ConsultationRoom initial={state()} client={client({ join })} />);
    fireEvent.click(button("Join waiting room"));
    expect(await screen.findByText(/not available for this consultation/)).toBeVisible();
  });
  it.each(["ended", "cancelled"] as const)("offers nothing to join when %s", (status) => {
    renderWithIntl(<ConsultationRoom initial={state({ status })} client={client()} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to my appointments" })).toBeVisible();
  });
  it("renders in Hindi", () => {
    renderWithIntl(<ConsultationRoom initial={state()} client={client()} />, { locale: "hi" });
    expect(screen.getByText(/112 पर कॉल करें/)).toBeVisible();
  });
});

it("lists open consultations soonest first, then the closed ones", () => {
  const at = (startsAt: string, status: ConsultationState["status"]) => state({ startsAt, status });
  const order = orderConsultations([
    at("2027-01-09", "scheduled"),
    at("2027-01-03", "ended"),
    at("2027-01-05", "live"),
    at("2027-01-04", "cancelled"),
  ]).map((c) => c.startsAt.slice(-2));
  expect(order).toEqual(["05", "09", "04", "03"]);
});

import type { ReactNode } from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ConsultationClient, ConsultationState } from "@acurexpress/api-contract";
import { renderWithIntl } from "@/test/render";
import { ConsultationRoom } from "./consultation-room";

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
const show = (initial: ConsultationState, c = client(), locale: "en" | "hi" = "en") =>
  renderWithIntl(
    <ConsultationRoom initial={initial} backHref="/w/x/doctor/consultations" client={c} />,
    {
      locale,
    },
  );

describe("the doctor's consultation", () => {
  it("admits the waiting patient only from inside the call", async () => {
    const waiting = state({ patientWaiting: true });
    const c = client({ join: ok(READY), state: ok(waiting) });
    show(waiting, c);
    expect(screen.getByText(/Test Patient is in the waiting room/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Admit" })).not.toBeInTheDocument();
    fireEvent.click(button("Start consultation"));
    fireEvent.click(await screen.findByRole("button", { name: "Admit" }));
    expect(c.admit).toHaveBeenCalledOnce();
  });
  it("ends for both only after confirming", async () => {
    const live = state({ status: "live", admitted: true, canEnd: true });
    const c = client({ join: ok(READY), state: ok({ ...live, status: "ended" }) });
    show(live, c);
    fireEvent.click(button("Start consultation"));
    fireEvent.click(await screen.findByRole("button", { name: "End for both" }));
    expect(c.end).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "End for both" }));
    expect(c.end).toHaveBeenCalledOnce();
    expect(await screen.findByText("The consultation has ended")).toBeVisible();
  });
  it("offers no End before the server allows it", async () => {
    show(state(), client({ join: ok(READY) }));
    fireEvent.click(button("Start consultation"));
    await screen.findByText(/call with/);
    expect(screen.queryByRole("button", { name: "End for both" })).not.toBeInTheDocument();
  });
  it("shows the result, and that a short call will be checked", () => {
    show(state({ status: "ended", result: "too_short" }));
    expect(screen.getByText(/under 3 minutes\. HCQ will check it/)).toBeVisible();
  });
  it("says why a suspended doctor cannot start, in Hindi too", () => {
    show(state({ blocked: "doctor_unavailable" }), client(), "hi");
    expect(screen.getByText(/HCQ से संपर्क करें/)).toBeVisible();
    expect(screen.getByRole("button", { name: "परामर्श शुरू करें" })).toBeDisabled();
  });
});

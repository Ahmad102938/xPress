import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackProvider } from "@acurexpress/ui";
import { renderWithIntl } from "@/test/render";
import { setClinicOffers } from "@/features/clinic-team/actions";
import { OffersPanel } from "./offers-panel";

const WS = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  rpc: vi.fn(async () => ({ data: null, error: null as { message: string } | null })),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/log", () => ({ partnerLog: vi.fn() }));
vi.mock("@/features/gate/gate", () => ({ requireActionState: async () => ({ ok: true }) }));
vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({ rpc: h.rpc }) }));

const show = (on: boolean, owner = true) =>
  renderWithIntl(
    <FeedbackProvider>
      <OffersPanel workspaceId={WS} on={on} owner={owner} />
    </FeedbackProvider>,
  );
beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("OF1: Accept HCQ offers", () => {
  it("the owner agrees only after reading what it means", async () => {
    vi.stubEnv("FLAG_OFFERS", "true");
    show(false);
    fireEvent.click(screen.getByRole("button", { name: "Accept offers" }));
    expect(h.rpc).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Accept offers" }),
      );
    });
    expect(h.rpc).toHaveBeenCalledWith("set_clinic_offers", { p_workspace: WS, p_on: true });
    expect(h.refresh).toHaveBeenCalled();
  });
  it("the team sees the state but has no button", () => {
    show(true, false);
    expect(screen.getByText("Your clinic accepts HCQ offers")).toBeVisible();
    expect(screen.getByText("Only the clinic owner can change this.")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("flag off: the server refuses to start, and still lets the owner stop", async () => {
    vi.stubEnv("FLAG_OFFERS", "false");
    expect(await setClinicOffers({ workspaceId: WS, on: true })).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(h.rpc).not.toHaveBeenCalled();
    expect((await setClinicOffers({ workspaceId: WS, on: false })).ok).toBe(true);
  });
  it("refuses input that is not a workspace", async () => {
    expect((await setClinicOffers({ workspaceId: "x", on: false })).ok).toBe(false);
  });
});

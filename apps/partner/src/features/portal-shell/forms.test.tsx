import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";
import hi from "@/i18n/messages/hi.json";
import { renderWithIntl } from "@/test/render";
import { SAMPLE_WORKSPACES, sampleData } from "@/portal/data/sample";
import type { HoursVM, RequestDetail, ShopProfileVM } from "@/portal/data";
import { HoursForm } from "@/features/shop/hours-form";
import { ShopProfileForm } from "@/features/shop/profile-form";
import { RequestsView } from "@/features/shop/requests-view";
import { FeedbackProvider } from "@acurexpress/ui";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { FilePickerDrop } from "./ui/file-picker";
import { STATUS_MAP } from "./ui/status";
import { isValidEmail, isValidPhone } from "@/features/shop/validation";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/w/sample-shop/shop",
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

const shop = SAMPLE_WORKSPACES.find((w) => w.id === "sample-shop")!;
const fetchSpy = vi.fn();
const TOAST = "Saving is not switched on yet. Your changes were not saved.";

function wrap(ui: React.ReactElement) {
  return renderWithIntl(<FeedbackProvider>{ui}</FeedbackProvider>);
}

beforeEach(() => {
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("status map", () => {
  it("every status has an English and a Hindi label", () => {
    for (const [kind, values] of Object.entries(STATUS_MAP)) {
      for (const value of Object.keys(values)) {
        const enLabel = (en.portal.status as Record<string, Record<string, string>>)[kind]?.[value];
        const hiLabel = (hi.portal.status as Record<string, Record<string, string>>)[kind]?.[value];
        expect(enLabel, `${kind}.${value}`).toBeTruthy();
        expect(hiLabel, `${kind}.${value}`).toBeTruthy();
      }
    }
  });

  it("uses the addendum's doctor labels exactly and never 'NMC Verified'", () => {
    expect(en.portal.status.doctorStatus).toEqual({
      pending_approval: "Pending approval",
      registered: "Registered Doctor",
      verified: "A-CureXpress Verified",
      suspended_expired: "Suspended / Expired",
    });
  });
});

describe("shop profile form", () => {
  async function profile(): Promise<ShopProfileVM> {
    const res = await sampleData.getProfile(shop);
    if (!res.available || res.data.type !== "shop") throw new Error("no sample");
    return res.data;
  }

  it("shows no save bar until something changes, then saves through notConnected only", async () => {
    wrap(<ShopProfileForm vm={await profile()} reference="SAMPLE-01" servicesHref="/x" />);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Shop name/), { target: { value: "Changed name" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    });
    expect(await screen.findByText(TOAST)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("validates before saving: required name and the 300 character limit", async () => {
    wrap(<ShopProfileForm vm={await profile()} reference="SAMPLE-01" servicesHref="/x" />);
    fireEvent.change(screen.getByLabelText(/Shop name/), { target: { value: " " } });
    fireEvent.change(screen.getByLabelText("Short description"), {
      target: { value: "x".repeat(301) },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    });
    const summary = screen.getByRole("alert");
    expect(summary).toHaveTextContent("Enter your shop name.");
    expect(summary).toHaveTextContent("Use 300 characters or fewer.");
    expect(screen.queryByText(TOAST)).toBeNull();
  });

  it("Discard restores the loaded values", async () => {
    wrap(<ShopProfileForm vm={await profile()} reference="SAMPLE-01" servicesHref="/x" />);
    const input = screen.getByLabelText(/Shop name/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Changed" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(input.value).toBe("Sample Medical Shop");
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("never offers a live stock option and shows no map embed", async () => {
    const { container } = wrap(
      <ShopProfileForm vm={await profile()} reference="SAMPLE-01" servicesHref="/x" />,
    );
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(container.querySelector("iframe, img")).toBeNull();
  });
});

describe("hours form", () => {
  it("blocks a closing time before the opening time", async () => {
    const res = await sampleData.getHours(shop);
    if (!res.available) throw new Error("no sample");
    wrap(
      <HoursForm vm={res.data as HoursVM} businessName="Sample" today="2026-12-02" weekday={2} />,
    );
    fireEvent.change(screen.getByLabelText("Monday: To"), { target: { value: "08:00" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Monday: Closing time must be after opening time.",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("customer requests", () => {
  async function rows(): Promise<RequestDetail[]> {
    const list = await sampleData.getRequests(shop);
    if (!list.available) throw new Error("no sample");
    return (await Promise.all(list.data.map((r) => sampleData.getRequest(shop, r.id)))).flatMap(
      (d) => (d.available ? [d.data] : []),
    );
  }

  it("filters by status tab and searches by id", async () => {
    wrap(<RequestsView rows={await rows()} initialId={null} today="2026-12-02" now={Date.now()} />);
    fireEvent.click(screen.getByRole("tab", { name: /^New/ }));
    expect(screen.getByText("Showing 3 of 8")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /^All/ }));
    fireEvent.change(screen.getByLabelText("Search by request ID"), { target: { value: "0007" } });
    expect(screen.getByText("Showing 1 of 8")).toBeInTheDocument();
  });

  it("the panel shows the privacy notice, keeps Call off until accepted, and declining needs a reason", async () => {
    wrap(
      <RequestsView rows={await rows()} initialId="REQ-0008" today="2026-12-02" now={Date.now()} />,
    );
    const panel = await screen.findByRole("dialog");
    expect(
      within(panel).getByText("Prescription and health details are never shown in this list."),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Call" })).toBeDisabled();
    fireEvent.click(within(panel).getByRole("button", { name: "Decline request" }));
    const confirm = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Decline request" }));
    expect(within(confirm).getByText("Please give a reason.")).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("controls never reach the network", () => {
  it("ConfirmDialog with a reason calls notConnected only", async () => {
    wrap(
      <ConfirmDialog
        trigger={<button type="button">End link</button>}
        title="End?"
        confirmLabel="End link"
        reasonLabel="Reason"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "End link" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Moving" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "End link" }));
    });
    expect(await screen.findByText(TOAST)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("FilePickerDrop shows the chosen file and makes no request", async () => {
    const { container } = wrap(<FilePickerDrop label="Upload" />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x".repeat(2048)], "licence.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByText(/licence\.pdf/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    });
    expect(await screen.findByText(TOAST)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("client-side checks", () => {
  it.each([
    ["+91 00000 00000", true],
    ["9876543210", true],
    ["919876543210", true],
    ["12345", false],
    ["", false],
  ])("phone %s → %s", (v, ok) => expect(isValidPhone(v)).toBe(ok));
  it.each([
    ["shop@example.com", true],
    ["no-at-sign", false],
    ["a@b", false],
  ])("email %s → %s", (v, ok) => expect(isValidEmail(v)).toBe(ok));
});

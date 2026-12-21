import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackProvider } from "@acurexpress/ui";
import { renderWithIntl } from "@/test/render";
import type { ShopProfileVM } from "@/portal/data";

/**
 * P1 real-shop forms (docs/specs/shop-partner-p1.md §14.4, §17.2): every save goes through its server
 * action (mocked here), never a client-side database call; usePortalForm with onSave handles pending,
 * the saved baseline and database field names; the Seed 1 path is covered in portal-shell/forms.test.tsx.
 */
const h = vi.hoisted(() => ({
  updateShopDetails: vi.fn(),
  submitShopProfile: vi.fn(),
  setTodayClosure: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("./actions", () => ({
  updateShopDetails: h.updateShopDetails,
  submitShopProfile: h.submitShopProfile,
  setTodayClosure: h.setTodayClosure,
  withdrawShopChange: vi.fn(),
  requestShopChange: vi.fn(),
  saveShopHours: vi.fn(),
  saveShopSpecialDay: vi.fn(),
  removeShopSpecialDay: vi.fn(),
}));
vi.mock("./file-actions", () => ({
  startShopFile: vi.fn(),
  finalizeShopFile: vi.fn(),
  discardShopFile: vi.fn(),
}));
vi.mock("@/features/auth/actions", () => ({
  sendSubmitReverifyCode: vi.fn(),
  verifySubmitReverifyCode: vi.fn(),
}));
vi.mock("@acurexpress/db/client", () => ({ createClient: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/w/x/shop/profile",
  useRouter: () => ({ replace: vi.fn(), refresh: h.refresh }),
}));

const { RealShopProfileForm } = await import("./profile-form");
const { SubmitProfileButton } = await import("./submit-profile");
const { ShopTodayCard } = await import("./today-card");
const { ChangeRequestPanel } = await import("./change-request-panel");

const SHOP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const vm: ShopProfileVM = {
  type: "shop",
  name: "Test Shop",
  description: "",
  hasPhoto: false,
  primaryPhone: "+919800000001",
  primaryPhoneVerified: false,
  alternatePhone: "",
  email: "",
  address: {
    street: "12 Test Street",
    locality: "",
    city: "Bhopal",
    state: "Madhya Pradesh",
    pincode: "462001",
  },
  addressConfirmed: true,
  services: [],
  stockMode: "confirm_with_shop",
  licences: [
    {
      kind: "drug_licence",
      number: "TEST-1",
      status: "pending_review",
      lastVerifiedOn: null,
      expiresOn: "2027-01-01",
    },
  ],
  gstinRequired: false,
  completeness: 75,
  real: {
    reference: "SHP-ABCD23",
    profile: { state: "draft", reason: null, verifiedOn: null, canSubmit: false },
    changes: [
      {
        kind: "display_name",
        open: {
          id: "r1",
          proposed: { display_name: "New Name" },
          createdAt: "2026-12-08T00:00:00Z",
        },
        lastDecided: null,
      },
      {
        kind: "primary_phone",
        open: null,
        lastDecided: {
          status: "rejected",
          reason: "Number did not answer",
          at: "2026-12-07T00:00:00Z",
        },
      },
    ],
    limits: { maxPendingChanges: 5 },
    address: {
      address_line1: "12 Test Street",
      address_line2: null,
      landmark: null,
      city: "Bhopal",
      state_code: "MP",
      pincode: "462001",
    },
    licences: [
      {
        kind: "drug_licence",
        number: "TEST-1",
        issuingAuthority: "Test",
        issuedOn: null,
        expiresOn: "2027-01-01",
      },
    ],
  },
};

function wrap(ui: React.ReactElement) {
  return renderWithIntl(<FeedbackProvider>{ui}</FeedbackProvider>);
}

beforeEach(() => {
  for (const fn of Object.values(h)) fn.mockReset();
  vi.stubGlobal("fetch", vi.fn());
});

describe("real shop profile form", () => {
  it("shows reviewed items read-only with their change state, and no L2 blocks", () => {
    wrap(<RealShopProfileForm vm={vm} shopId={SHOP} maskedEmail="t***@example.test" />);
    expect(screen.queryByRole("textbox", { name: /Shop name/ })).toBeNull();
    expect(screen.getByText("Waiting for HCQ review")).toBeInTheDocument();
    expect(screen.getByText(/Requested: New Name/)).toBeInTheDocument();
    expect(screen.getByText(/Number did not answer/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request change: Main phone" })).toBeInTheDocument();
    expect(screen.queryByText(/Stock/)).toBeNull();
    expect(screen.queryByText(/Map/)).toBeNull();
    expect(screen.getByText("SHP-ABCD23")).toBeInTheDocument();
  });

  it("saves live fields through the server action only; the saved values become the baseline", async () => {
    let resolve: (v: unknown) => void = () => {};
    h.updateShopDetails.mockImplementation(() => new Promise((r) => (resolve = r)));
    wrap(<RealShopProfileForm vm={vm} shopId={SHOP} maskedEmail={null} />);
    fireEvent.change(screen.getByLabelText(/Alternate phone/), {
      target: { value: "98111 11111" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled(),
    );
    expect(h.updateShopDetails).toHaveBeenCalledWith({
      shopId: SHOP,
      description: "",
      alternatePhone: "+919811111111",
      email: "",
    });
    await act(async () => resolve({ ok: true }));
    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("puts a database field error on the form field (fieldNames)", async () => {
    h.updateShopDetails.mockResolvedValue({
      ok: false,
      error: "invalid_field",
      field: "business_email",
    });
    wrap(<RealShopProfileForm vm={vm} shopId={SHOP} maskedEmail={null} />);
    fireEvent.change(screen.getByLabelText(/Business email/), { target: { value: "a@b.co" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please check the highlighted field.",
    );
  });

  it("checks the 500-character description limit (U7)", async () => {
    wrap(<RealShopProfileForm vm={vm} shopId={SHOP} maskedEmail={null} />);
    fireEvent.change(screen.getByLabelText("Short description"), {
      target: { value: "x".repeat(501) },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Use 500 characters or fewer.");
    expect(h.updateShopDetails).not.toHaveBeenCalled();
  });
});

describe("change request panel fields per kind", () => {
  const current = { name: vm.name, primaryPhone: vm.primaryPhone, real: vm.real! };
  it.each([
    ["display_name", ["Shop name"], false],
    ["address", ["Street address", "City", "State", "PIN code"], true],
    ["drug_licence", ["Number", "Issuing authority", "Expiry date"], true],
    ["logo", [], true],
  ] as const)("%s shows its fields, a reason and the file it needs", (kind, labels, hasFile) => {
    wrap(
      <ChangeRequestPanel
        open
        onOpenChange={() => {}}
        shopId={SHOP}
        kind={kind}
        current={current}
        maskedEmail={null}
      />,
    );
    for (const label of labels)
      expect(screen.getAllByLabelText(new RegExp(label)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/Why are you changing this/)).toBeInTheDocument();
    expect(screen.queryAllByText(/Supporting file|Address proof/).length > 0).toBe(hasFile);
  });
});

describe("submit profile (P-10)", () => {
  it("is disabled with its reason until the checklist allows it", () => {
    wrap(<SubmitProfileButton shopId={SHOP} state="draft" canSubmit={false} />);
    expect(screen.getByRole("button", { name: "Submit profile for review" })).toBeDisabled();
    expect(screen.getByText("Finish the required steps first.")).toBeInTheDocument();
  });
  it("submits through the action and names missing steps on failure", async () => {
    h.submitShopProfile.mockResolvedValue({
      ok: false,
      error: "checklist_incomplete",
      steps: ["hours"],
    });
    wrap(<SubmitProfileButton shopId={SHOP} state="draft" canSubmit />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Submit profile for review" }));
    });
    expect(h.submitShopProfile).toHaveBeenCalledWith({ shopId: SHOP });
    expect(await screen.findByText(/Still to do: Opening hours/)).toBeInTheDocument();
  });
});

describe("today switch (P-5)", () => {
  it("confirms, then sets today's closure", async () => {
    h.setTodayClosure.mockResolvedValue({ ok: true });
    wrap(
      <ShopTodayCard
        open
        from="09:00"
        to="21:00"
        temporarilyClosed={false}
        dateLabel="Tuesday"
        hoursHref="/x"
        real={{ shopId: SHOP, today: "2026-12-08" }}
      />,
    );
    fireEvent.click(screen.getByRole("switch"));
    expect(h.setTodayClosure).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Close for today" }));
    });
    expect(h.setTodayClosure).toHaveBeenCalledWith({ shopId: SHOP, on: true, date: "2026-12-08" });
    expect(await screen.findByText("Closed for today.")).toBeInTheDocument();
  });
});

describe("hours tips (S-UI1 §6.3)", () => {
  it("a real shop sees three tips, with no figures and no distance or delivery claim", async () => {
    const { HoursForm } = await import("./hours-form");
    const week = Array.from({ length: 7 }, (_, day) => ({
      day,
      open: day < 6,
      from: "09:00",
      to: "21:00",
      breaks: [],
    }));
    renderWithIntl(
      <FeedbackProvider>
        <HoursForm
          vm={{
            weekly: week,
            specialDays: [],
            temporarilyClosed: { on: false, from: null, to: null, note: "" },
          }}
          businessName="Test Shop"
          today="2026-12-15"
          weekday={1}
          shopId={SHOP}
        />
      </FeedbackProvider>,
    );
    const tips = screen.getByRole("heading", { name: "Hours tips" }).closest("section")!;
    expect(tips.querySelectorAll("li")).toHaveLength(3);
    expect(tips.textContent).not.toMatch(/\d|%/);
    const preview = screen.getByRole("heading", { name: /preview/i }).closest("section")!;
    expect(preview.textContent).not.toMatch(/km|mins|delivery/i);
  });
});

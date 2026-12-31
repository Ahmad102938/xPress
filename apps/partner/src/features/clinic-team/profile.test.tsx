import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FeedbackProvider } from "@acurexpress/ui";
import { renderWithIntl } from "@/test/render";
import type { ListingStatus } from "@/portal/listing-status";
import { requestClinicChange } from "./actions";
import type { ClinicProfileData } from "./data";
import type { ClinicPreviewFacts } from "./preview";
import { ClinicProfileEditor } from "./profile-editor";
import { RegisteredDetails } from "./registered-details";
import { ClinicStatusStrip } from "./status-strip";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/w/c1/clinic/profile",
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("./actions", () => ({
  requestClinicChange: vi.fn(),
  saveClinicProfile: vi.fn(async () => ({ ok: true })),
  setClinicPaused: vi.fn(),
  submitClinicProfile: vi.fn(),
  withdrawClinicChange: vi.fn(),
}));
vi.mock("./logo-actions", () => ({ finalizeClinicLogo: vi.fn(), startClinicLogo: vi.fn() }));
vi.mock("@acurexpress/db/client", () => ({ createClient: vi.fn() }));

function clinic(over: Partial<ClinicProfileData> = {}): ClinicProfileData {
  return {
    reference: "CLN-TEST01",
    role: "owner",
    acceptsOffers: false,
    name: "Test Clinic",
    phone: "9000000001",
    address: "1 Test Road, Bhopal, 462001",
    description: "",
    email: "",
    facilities: [],
    accessibility: [],
    customFacilities: [],
    customAccessibility: [],
    tagRemovals: [],
    appointmentInstructions: "",
    licence: {
      number: null,
      authority: null,
      expiresOn: null,
      verifiedOn: null,
      status: "unknown",
    },
    lifecycle: { state: "open", pausedSide: null, pauseReason: null, closeReason: null },
    review: { state: "draft", reason: null, missing: ["description", "licence"] },
    addressParts: {
      line1: "1 Test Road",
      line2: "",
      landmark: "",
      city: "Bhopal",
      state_code: "MP",
      pincode: "462001",
    },
    pin: null,
    changes: [],
    ...over,
  };
}

const notListed: ListingStatus = {
  reference: "CLN-TEST01",
  type: "clinic",
  listed: false,
  reasons: ["no_consent"],
  onMap: false,
};

function strip(
  data: ClinicProfileData,
  listing: ListingStatus | null = notListed,
  publicUrl: string | null = null,
) {
  renderWithIntl(
    <FeedbackProvider>
      <ClinicStatusStrip
        workspaceId="c1"
        data={data}
        bookingOpen={false}
        listing={listing}
        publicUrl={publicUrl}
      />
    </FeedbackProvider>,
  );
  return within(screen.getByRole("region", { name: "Your clinic status" }));
}

describe("UI-R2 clinic status strip", () => {
  it("§7.1: a clinic not in the directory is never told it is listed", () => {
    const s = strip(clinic());
    expect(s.getByText(/Patients cannot find your clinic yet/)).toBeTruthy();
    expect(s.queryByText(/Your clinic is listed/)).toBeNull();
    expect(s.getByText("Not visible to patients")).toBeTruthy();
    expect(s.getByText(/You have not agreed to be listed/)).toBeTruthy();
    expect(s.queryByRole("link", { name: /Open public page/ })).toBeNull();
  });

  it("a listed clinic keeps the listed sentence and links its public page", () => {
    const s = strip(
      clinic(),
      { ...notListed, listed: true, reasons: [], onMap: true },
      "https://example.test/clinics/CLN-TEST01",
    );
    expect(s.getByText(/Your clinic is listed/)).toBeTruthy();
    expect(s.getByRole("link", { name: /Open public page/ }).getAttribute("href")).toBe(
      "https://example.test/clinics/CLN-TEST01",
    );
  });

  it("review: counts the ready steps and keeps Submit off until all four are done", () => {
    const s = strip(clinic());
    expect(s.getByText("· 2 of 4 ready")).toBeTruthy();
    expect(s.getByRole("button", { name: "Submit for HCQ review" })).toHaveProperty(
      "disabled",
      true,
    );
    // Open steps link to where they are done; hours go to the opening hours page.
    expect(
      s.getByRole("link", { name: "Add a short description of your clinic" }).getAttribute("href"),
    ).toBe("#clinic-about");
  });

  it("licence: shows the database status; an expired licence says so", () => {
    const s = strip(
      clinic({
        licence: {
          number: "LIC-1",
          authority: "Test Authority",
          expiresOn: "2026-01-01",
          verifiedOn: null,
          status: "expired",
        },
      }),
    );
    expect(s.getByText("Expired")).toBeTruthy();
    expect(s.getByText("LIC-1")).toBeTruthy();
    expect(s.getByText("Not verified by HCQ yet")).toBeTruthy();
  });
});

function details(data: ClinicProfileData) {
  renderWithIntl(
    <FeedbackProvider>
      <RegisteredDetails workspaceId="c1" data={data} />
    </FeedbackProvider>,
  );
}

describe("UI-R2 registered details", () => {
  it("a pending change shows what was asked and offers Withdraw, not a new request", () => {
    details(
      clinic({
        changes: [
          {
            id: "r1",
            kind: "name",
            proposed: { name: "New Test Clinic" },
            status: "pending",
            requestedAt: "2026-12-20T10:00:00Z",
            decisionReason: null,
          },
        ],
      }),
    );
    const row = within(screen.getByRole("row", { name: /Clinic name/ }));
    expect(row.getByText("Asked: New Test Clinic")).toBeTruthy();
    expect(row.getByRole("button", { name: /Withdraw/ })).toBeTruthy();
    expect(row.queryByRole("button", { name: /Request a change/ })).toBeNull();
  });

  it("the request dialog starts on its field and stays open while it sends", async () => {
    vi.mocked(requestClinicChange).mockImplementation(() => new Promise(() => {}));
    details(clinic());
    fireEvent.click(screen.getByRole("button", { name: /Request a change\s*: Clinic name/ }));
    const dialog = await screen.findByRole("dialog", { name: "Change Clinic name" });
    const field = within(dialog).getByLabelText(/New Clinic name/);
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.change(field, { target: { value: "New Test Clinic" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send to HCQ" }));
    await within(dialog).findByRole("button", { name: "Sending…" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Change Clinic name" })).toBeTruthy();
  });
});

const facts: ClinicPreviewFacts = {
  name: "Test Clinic",
  address: "1 Test Road, Bhopal, 462001",
  logoUrl: null,
  hoursText: "Opening hours not set",
  doctors: [{ key: "l1", name: "Dr Test One", speciality: "General physician", feePaise: 50_000 }],
};

describe("UI-R2 clinic profile form and preview", () => {
  it("the preview follows the form: description and facility chips", () => {
    renderWithIntl(
      <FeedbackProvider>
        <ClinicProfileEditor workspaceId="c1" data={clinic()} facts={facts} />
      </FeedbackProvider>,
    );
    const preview = within(screen.getByRole("region", { name: "How patients see your clinic" }));
    expect(preview.getByText("No description yet.")).toBeTruthy();
    expect(preview.getByText("Dr Test One")).toBeTruthy();
    expect(preview.getByText("Opening hours not set")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Short description/), {
      target: { value: "A family clinic." },
    });
    fireEvent.click(screen.getByLabelText("Laboratory"));
    expect(preview.getByText("A family clinic.")).toBeTruthy();
    expect(
      within(preview.getByRole("list", { name: "Facilities and accessibility" })).getByText(
        "Laboratory",
      ),
    ).toBeTruthy();
    expect(screen.getAllByText("Unsaved changes").length).toBeGreaterThan(0);
  });
});

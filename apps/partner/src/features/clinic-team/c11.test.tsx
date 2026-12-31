import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CLINIC_ACCESSIBILITY, CLINIC_FACILITIES, clinicProfileInput } from "@acurexpress/core";
import { FeedbackProvider } from "@acurexpress/ui";
import en from "@/i18n/messages/en.json";
import { renderWithIntl } from "@/test/render";
import { saveClinicProfile } from "./actions";
import type { ClinicPhoto, ClinicProfileData } from "./data";
import { parseClinicPhotos } from "./data";
import { startClinicPhoto } from "./photo-actions";
import { ClinicPhotosPanel } from "./photos-panel";
import { ClinicProfileEditor } from "./profile-editor";

// C11 (docs/specs/clinic-c11-tags-and-photos.md §5.3, §6.4): custom tags and the clinic photos panel.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/w/c1/clinic/profile",
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("./actions", () => ({ saveClinicProfile: vi.fn(async () => ({ ok: true })) }));
vi.mock("./photo-actions", () => ({
  startClinicPhoto: vi.fn(async () => ({ ok: false, error: "too_many_photos" })),
  finishClinicPhoto: vi.fn(),
  moveClinicPhoto: vi.fn(async () => ({ ok: true })),
  removeClinicPhoto: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@acurexpress/db/client", () => ({ createClient: vi.fn() }));

const WS = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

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
    customFacilities: ["Physiotherapy room"],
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
    review: { state: "approved", reason: null, missing: [] },
    addressParts: { line1: "", line2: "", landmark: "", city: "", state_code: "", pincode: "" },
    pin: null,
    changes: [],
    ...over,
  };
}
const facts = { name: "Test Clinic", address: "", logoUrl: null, hoursText: null, doctors: [] };

function editor(data: ClinicProfileData) {
  renderWithIntl(
    <FeedbackProvider>
      <ClinicProfileEditor workspaceId={WS} data={data} facts={facts} />
    </FeedbackProvider>,
  );
}

describe("C11 custom tags", () => {
  it("shows the clinic's tags with a counter, in the preview too, and saves them", async () => {
    editor(clinic());
    expect(screen.getByText("1 of 10")).toBeTruthy();
    const input = screen.getByLabelText(/Add your own facilities/);
    fireEvent.change(input, { target: { value: "Dental chair," } });
    expect(screen.getByText("2 of 10")).toBeTruthy();
    const preview = within(screen.getByRole("region", { name: "How patients see your clinic" }));
    expect(preview.getByText("Dental chair")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Save changes" })[0]!);
    await waitFor(() =>
      expect(vi.mocked(saveClinicProfile)).toHaveBeenCalledWith(
        expect.objectContaining({ customFacilities: ["Physiotherapy room", "Dental chair"] }),
      ),
    );
  });

  it("stops at 10 and says how to add another", () => {
    editor(clinic({ customFacilities: Array.from({ length: 10 }, (_, i) => `Room ${i + 1}`) }));
    const input = screen.getByLabelText(/Add your own facilities/) as HTMLInputElement;
    expect(input.placeholder).toBe("10 added. Remove one to add another.");
    expect(input.readOnly).toBe(true);
  });

  it("explains a tag the database refused", async () => {
    vi.mocked(saveClinicProfile).mockResolvedValueOnce({
      ok: false,
      error: "invalid_field",
      field: "custom_facilities",
    });
    editor(clinic());
    fireEvent.change(screen.getByLabelText(/Short description/), { target: { value: "Hello" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Save changes" })[0]!);
    expect((await screen.findAllByText(/One of these tags can't be shown/)).length).toBeGreaterThan(
      0,
    );
  });

  it("shows why HCQ removed a tag", () => {
    editor(
      clinic({
        tagRemovals: [
          {
            group: "facilities",
            tag: "Best clinic",
            reason: "Claims are not allowed",
            removedAt: "2026-12-27T10:00:00Z",
          },
        ],
      }),
    );
    expect(screen.getByText('HCQ removed "Best clinic": Claims are not allowed')).toBeTruthy();
  });

  it("the form schema allows up to 10 tags of 2-30 characters (content is the database's)", () => {
    const base = {
      workspaceId: WS,
      description: "",
      appointmentInstructions: "",
      email: "",
      facilities: [],
      accessibility: [],
    };
    expect(
      clinicProfileInput.safeParse({ ...base, customFacilities: ["  Lift  lobby "] }).data
        ?.customFacilities,
    ).toEqual(["Lift lobby"]);
    expect(clinicProfileInput.safeParse({ ...base, customFacilities: ["x"] }).success).toBe(false);
    expect(
      clinicProfileInput.safeParse({ ...base, customFacilities: Array(11).fill("Room") }).success,
    ).toBe(false);
    expect(clinicProfileInput.safeParse(base).success).toBe(true);
  });

  it("the database's English option labels match the form's labels", () => {
    const sql = readFileSync(
      resolve(
        __dirname,
        "../../../../../supabase/migrations/20261228090100_c11b_tags_and_photos.sql",
      ),
      "utf8",
    );
    const labels = (group: string) => {
      const m = new RegExp(
        `p_group = '${group}' then[\\s\\S]*?v_labels := array\\[([\\s\\S]*?)\\];`,
      ).exec(sql);
      return [...(m?.[1] ?? "").matchAll(/'([^']*)'/g)].map((x) => x[1]);
    };
    const messages = en.portal.clinicProfile as unknown as Record<string, Record<string, string>>;
    expect(labels("facilities")).toEqual(CLINIC_FACILITIES.map((k) => messages.facilities![k]));
    expect(labels("accessibility")).toEqual(
      CLINIC_ACCESSIBILITY.map((k) => messages.accessibility![k]),
    );
  });
});

const photo = (over: Partial<ClinicPhoto>): ClinicPhoto => ({
  id: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c40",
  position: 1,
  hidden: false,
  hiddenReason: null,
  available: true,
  createdAt: "2026-12-27T10:00:00Z",
  ...over,
});

function panel(photos: ClinicPhoto[]) {
  renderWithIntl(
    <FeedbackProvider>
      <ClinicPhotosPanel workspaceId={WS} clinicName="Test Clinic" photos={photos} />
    </FeedbackProvider>,
  );
}

describe("C11 clinic photos panel", () => {
  it("is empty with a clear next step", () => {
    panel([]);
    expect(screen.getByText("No photos yet. Patients see these on your clinic page.")).toBeTruthy();
    expect(screen.getByText("0 of 8")).toBeTruthy();
  });

  it("shows photos from the partner route, and a hidden one only by its reason", () => {
    panel([
      photo({}),
      photo({
        id: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c41",
        position: 2,
        hidden: true,
        available: false,
        hiddenReason: "A face is visible",
      }),
    ]);
    const img = screen.getByRole("img", { name: "Photo 1 of Test Clinic" });
    expect(img.getAttribute("src")).toBe(
      `/api/photo/clinic/${WS}/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c40`,
    );
    expect(screen.queryByRole("img", { name: "Photo 2 of Test Clinic" })).toBeNull();
    expect(screen.getByText("Hidden by HCQ")).toBeTruthy();
    expect(screen.getByText("Reason: A face is visible")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Move photo 1 earlier" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("turns Add off at 8 photos", () => {
    panel(
      Array.from({ length: 8 }, (_, i) =>
        photo({ id: `0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c5${i}`, position: i + 1 }),
      ),
    );
    expect(screen.getByRole("button", { name: "Add a photo" })).toHaveProperty("disabled", true);
  });

  it("asks for the content confirmation before any upload starts", async () => {
    panel([]);
    fireEvent.click(screen.getByRole("button", { name: "Add a photo" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a clinic photo" });
    fireEvent.change(within(dialog).getByLabelText(/^Photo/), {
      target: { files: [new File(["x"], "room.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Upload photo" }));
    expect(await within(dialog).findByText("Please confirm before uploading.")).toBeTruthy();
    expect(vi.mocked(startClinicPhoto)).not.toHaveBeenCalled();
  });

  it("reads the gallery in order and ignores malformed rows", () => {
    expect(
      parseClinicPhotos([
        { id: "b", position: 2, hidden: false, available: true },
        { id: "a", position: 1, hidden: true, hidden_reason: "x", available: false },
        { position: 3 },
      ]).map((p) => p.id),
    ).toEqual(["a", "b"]);
  });
});

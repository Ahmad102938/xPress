import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

/** C11 (docs/specs/clinic-c11-tags-and-photos.md §5.5, §6.6): the Photos and Facilities cards. */
const hideClinicPhoto = vi.fn();
const openClinicPhoto = vi.fn();
const removeClinicCustomTag = vi.fn();
const markClinicPhotosReviewed = vi.fn();
vi.mock("./actions", () => ({
  hideClinicPhoto: (...a: unknown[]) => hideClinicPhoto(...a),
  openClinicPhoto: (...a: unknown[]) => openClinicPhoto(...a),
  removeClinicCustomTag: (...a: unknown[]) => removeClinicCustomTag(...a),
  markClinicPhotosReviewed: (...a: unknown[]) => markClinicPhotosReviewed(...a),
  unhideClinicPhoto: vi.fn(),
}));
vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { parseClinicDetail, parseClinicPhotos } = await import("./data");
const { ClinicPhotos, photoActions } = await import("./components/clinic-photos");
const { ClinicFacilities } = await import("./components/clinic-facilities");

const CLINIC = "a1000000-0000-4000-8000-000000000001";
const P1 = "b1000000-0000-4000-8000-000000000001";
const P2 = "b1000000-0000-4000-8000-000000000002";
const photo = (id: string, position: number, state: string, extra: object = {}) => ({
  id,
  position,
  state,
  uploaded_by: "Test Owner",
  created_at: "2026-12-27T10:00:00Z",
  ...extra,
});

beforeEach(() => {
  hideClinicPhoto.mockReset();
  openClinicPhoto.mockReset();
  removeClinicCustomTag.mockReset();
  markClinicPhotosReviewed.mockReset();
});

describe("C11 admin data", () => {
  it("reads tags, removals and photos, and older payloads without them", () => {
    const base = { id: CLINIC, reference: "CLN-TEST01" };
    const old = parseClinicDetail(base)!;
    expect(old.photos).toEqual([]);
    expect(old.customFacilities).toEqual([]);
    const d = parseClinicDetail({
      ...base,
      facilities: ["parking"],
      custom_facilities: ["Dental chair"],
      tag_removals: [
        { group: "facilities", tag: "Best", reason: "Claim", removed_at: "x", removed_by: "S" },
      ],
      photos: [photo(P1, 1, "new"), { id: P2, state: "unknown" }],
    })!;
    expect(d.facilities).toEqual(["parking"]);
    expect(d.customFacilities).toEqual(["Dental chair"]);
    expect(d.tagRemovals[0]?.tag).toBe("Best");
    expect(d.photos.map((p) => p.id)).toEqual([P1]);
  });

  it("offers only the actions the database allows in each state", () => {
    expect(photoActions("new")).toEqual({
      open: true,
      hide: true,
      hideAndDelete: true,
      unhide: false,
    });
    expect(photoActions("hidden")).toEqual({
      open: true,
      hide: false,
      hideAndDelete: true,
      unhide: true,
    });
    expect(photoActions("deleting")).toEqual({
      open: true,
      hide: false,
      hideAndDelete: false,
      unhide: false,
    });
    expect(photoActions("deleted").open).toBe(false);
    expect(photoActions("removed")).toEqual({
      open: true,
      hide: false,
      hideAndDelete: false,
      unhide: false,
    });
  });
});

describe("C11 Photos card", () => {
  const rows = parseClinicPhotos([
    photo(P1, 1, "new"),
    photo(P2, 2, "hidden", { hidden_reason: "A face is visible" }),
  ]);

  it("shows no thumbnails; states are words, and the hidden reason is shown", () => {
    renderWithIntl(<ClinicPhotos clinicId={CLINIC} photos={rows} canDecide reasonMinChars={10} />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("New, not looked at")).toBeTruthy();
    expect(screen.getByText("Reason shown to the clinic: A face is visible")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark 1 photo reviewed" })).toBeTruthy();
  });

  it("hides with a reason through the action", async () => {
    hideClinicPhoto.mockResolvedValue({ ok: true });
    renderWithIntl(<ClinicPhotos clinicId={CLINIC} photos={rows} canDecide reasonMinChars={10} />);
    fireEvent.click(screen.getByRole("button", { name: "Hide photo 1" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "A patient is visible" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hide" }));
    await waitFor(() =>
      expect(hideClinicPhoto).toHaveBeenCalledWith({
        clinicId: CLINIC,
        photoId: P1,
        reason: "A patient is visible",
        deleteBytes: false,
      }),
    );
  });

  it("without decide permission: Open only", () => {
    renderWithIntl(
      <ClinicPhotos clinicId={CLINIC} photos={rows} canDecide={false} reasonMinChars={10} />,
    );
    expect(screen.getAllByRole("button", { name: /^Open/ })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /Hide|Show again|Mark/ })).toBeNull();
  });

  it("explains a photo that already changed", async () => {
    openClinicPhoto.mockResolvedValue({ ok: false, error: "file_unavailable" });
    renderWithIntl(<ClinicPhotos clinicId={CLINIC} photos={rows} canDecide reasonMinChars={10} />);
    fireEvent.click(screen.getByRole("button", { name: "Open photo 1" }));
    expect(await screen.findByText("This photo's file is no longer available.")).toBeTruthy();
  });
});

describe("C11 Facilities card", () => {
  const detail = {
    facilities: ["parking"],
    accessibility: [],
    customFacilities: ["Dental chair"],
    customAccessibility: [],
    tagRemovals: [],
  };
  it("names fixed options and marks the clinic's own tags in words", () => {
    renderWithIntl(
      <ClinicFacilities clinicId={CLINIC} detail={detail} canDecide reasonMinChars={10} />,
    );
    expect(screen.getByText("Parking")).toBeTruthy();
    expect(screen.getByText("Dental chair")).toBeTruthy();
    expect(screen.getAllByText(/added by the clinic/).length).toBeGreaterThan(0);
    expect(screen.getByText("None listed.")).toBeTruthy();
  });
  it("removes a custom tag by its text with a reason", async () => {
    removeClinicCustomTag.mockResolvedValue({ ok: true });
    renderWithIntl(
      <ClinicFacilities clinicId={CLINIC} detail={detail} canDecide reasonMinChars={10} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove tag Dental chair" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "Not a facility" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove tag" }));
    await waitFor(() =>
      expect(removeClinicCustomTag).toHaveBeenCalledWith({
        clinicId: CLINIC,
        group: "facilities",
        tag: "Dental chair",
        reason: "Not a facility",
      }),
    );
  });
});

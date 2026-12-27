import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/render";
import { PhotoGallery, type GalleryLabels } from "./photo-gallery";

/** C11 (docs/specs/clinic-c11-tags-and-photos.md §6.5): the clinic photo strip and its dialog. Synthetic data. */
const IDS = [
  "b1000000-0000-4000-8000-000000000001",
  "b1000000-0000-4000-8000-000000000002",
  "b1000000-0000-4000-8000-000000000003",
];
const labels: GalleryLabels = {
  title: "Photos of the clinic",
  alts: IDS.map((_, i) => `Photo ${i + 1} of Test Clinic`),
  opens: IDS.map((_, i) => `Open photo ${i + 1} of 3`),
  counters: IDS.map((_, i) => `Photo ${i + 1} of 3`),
  previous: "Previous",
  next: "Next",
  close: "Close",
};
const render = (ids = IDS) =>
  renderWithIntl(<PhotoGallery reference="CLN-ABC234" photoIds={ids} labels={labels} />);

describe("PhotoGallery", () => {
  it("shows lazy thumbnails from the photo route, by photo id", () => {
    render();
    const img = screen.getByRole("img", { name: "Photo 1 of Test Clinic" });
    expect(img.getAttribute("src")).toBe(`/api/directory/photo/CLN-ABC234/${IDS[0]}`);
    expect(img.getAttribute("loading")).toBe("lazy");
  });

  it("opens large, steps with Next and the arrow keys, wraps, and returns focus to the opening tile", async () => {
    render();
    const tile = screen.getByRole("button", { name: "Open photo 2 of 3" });
    fireEvent.click(tile);
    const dialog = await screen.findByRole("dialog", { name: "Photo 2 of Test Clinic" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Next/ }));
    expect(await screen.findByRole("dialog", { name: "Photo 3 of Test Clinic" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" });
    expect(await screen.findByRole("dialog", { name: "Photo 1 of Test Clinic" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open photo 2 of 3" }));
  });

  it("drops a photo that fails to load, and shows nothing when none are left", () => {
    render([IDS[0]!]);
    fireEvent.error(screen.getByRole("img", { name: "Photo 1 of Test Clinic" }));
    expect(screen.queryByRole("region", { name: "Photos of the clinic" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Photos of the clinic" })).toBeNull();
  });
});

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

/** P3 licence controls on the shop page (docs/specs/partner-p3-document-verification.md §3.5, §6). */
const decideLicence = vi.fn();
vi.mock("./actions", () => ({
  decideLicence: (...args: unknown[]) => decideLicence(...args),
  openShopFile: vi.fn(),
}));
vi.mock("@/features/review/actions", () => ({ openDocument: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { shopFixture } = await import("./detail.fixture");
const { parseShopDetail } = await import("./schema");
const { LicenceActions } = await import("./components/licence-actions");

const licence = shopFixture.licences[0]!;
const shopId = "a1000000-0000-4000-8000-000000000001";

beforeEach(() => decideLicence.mockReset());

describe("licence schema (P3, release order §8)", () => {
  it("parses payloads with and without the P3 keys", () => {
    expect(parseShopDetail(shopFixture)).not.toBeNull();
    const parsed = parseShopDetail({
      ...shopFixture,
      licences: [
        {
          ...licence,
          needs_update: true,
          rejection_reason: "Blurred copy",
          document_id: "c1000000-0000-4000-8000-000000000001",
          application_id: null,
          file_id: null,
          rejected_at: "2026-12-09T05:00:00Z",
          last_verified_at: null,
        },
      ],
    });
    expect(parsed?.licences[0]?.needs_update).toBe(true);
  });
});

describe("licence actions", () => {
  it("shows the rejection with text and lets staff verify", async () => {
    decideLicence.mockResolvedValue({ ok: true });
    renderWithIntl(
      <LicenceActions
        shopId={shopId}
        licence={{ ...licence, needs_update: true, rejection_reason: "Blurred copy" }}
        canDecide
        reasonMinChars={10}
      />,
    );
    expect(screen.getByText("Needs update: Blurred copy")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Verify: Drug licence" }));
    const confirm = await screen.findAllByRole("button", { name: "Verify" });
    fireEvent.click(confirm[confirm.length - 1]!);
    await waitFor(() =>
      expect(decideLicence).toHaveBeenCalledWith({
        shopId,
        kind: "drug_licence",
        decision: "verify",
        reason: "",
      }),
    );
  });

  it("a verified licence says so and offers no second Verify; Reject stays", () => {
    renderWithIntl(
      <LicenceActions
        shopId={shopId}
        licence={{ ...licence, last_verified_on: "2026-12-10", needs_update: false }}
        canDecide
        reasonMinChars={10}
      />,
    );
    expect(screen.getByText("Verified by HCQ on 10 Dec 2026")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Verify: Drug licence" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reject licence: Drug licence" }),
    ).toBeInTheDocument();
  });

  it("offers no decisions to read-only staff", () => {
    renderWithIntl(
      <LicenceActions shopId={shopId} licence={licence} canDecide={false} reasonMinChars={10} />,
    );
    expect(screen.queryByRole("button", { name: /Verify|Reject/ })).not.toBeInTheDocument();
  });
});

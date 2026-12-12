import { screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";
import { renderWithIntl } from "@/test/render";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en", messages: en, namespace: namespace as never }),
}));
const { DirectoryStatusCard, reasonKey } = await import("./directory-status-card");

const base = { reference: "CLN-ABC234", type: "clinic" as const, onMap: true };

describe("directory status card (C1 S4)", () => {
  it("listed clinic: patients can find it, on the map, public reference", async () => {
    renderWithIntl(
      await DirectoryStatusCard({ status: { ...base, listed: true, reasons: [] }, type: "clinic" }),
    );
    expect(screen.getByText("Patients can find your clinic on A-CureXpress.")).toBeVisible();
    expect(screen.getByText("Your clinic is on the map.")).toBeVisible();
    expect(screen.getByText("Your public reference: CLN-ABC234")).toBeVisible();
  });
  it("not listed: each reason in partner wording, unknown codes as 'being checked'", async () => {
    renderWithIntl(
      await DirectoryStatusCard({
        status: { ...base, listed: false, onMap: false, reasons: ["hidden", "mystery", "other"] },
        type: "clinic",
      }),
    );
    expect(screen.getByText("Patients cannot find you yet:")).toBeVisible();
    expect(screen.getByText("HCQ has hidden your listing. Contact partner support.")).toBeVisible();
    expect(screen.getAllByText("Your listing is being checked.")).toHaveLength(1);
    expect(screen.getByText(/not on the map yet/)).toBeVisible();
  });
  it("no status: no listed or not-listed claim", async () => {
    renderWithIntl(await DirectoryStatusCard({ status: null, type: "doctor" }));
    expect(screen.getByText(/being set up/)).toBeVisible();
    expect(screen.queryByText(/Patients can find/)).toBeNull();
    expect(screen.queryByText(/cannot find/)).toBeNull();
  });
  it("a doctor never sees map wording", async () => {
    renderWithIntl(
      await DirectoryStatusCard({
        status: {
          ...base,
          reference: "DOC-ABC234",
          type: "independent_doctor",
          listed: true,
          reasons: [],
        },
        type: "doctor",
      }),
    );
    expect(screen.getByText("Patients can find you on A-CureXpress.")).toBeVisible();
    expect(screen.queryByText(/map/)).toBeNull();
  });
  it("maps reason codes", () => {
    expect(reasonKey("registration_unverified")).toBe("registration_unverified");
    expect(reasonKey("shop_state")).toBe("unknown");
  });
});

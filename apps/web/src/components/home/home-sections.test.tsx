import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocationProvider } from "@/features/location/location-provider";

// L2: the Home shops map needs the app router and Google; here it renders its fallback (the illustration).
vi.mock("@/features/directory/components/home-shops-map", () => ({
  HomeShopsMap: ({ fallback }: { fallback: React.ReactNode }) => fallback,
}));
import { partnerHrefsFound, partnerTextFound } from "@/test/partner-free";
import { renderWithIntl } from "@/test/render";
import { ClinicsRow } from "./clinics-row";
import { Faq } from "./faq";
import { HowItWorks } from "./how-it-works";
import { ShopMapTeaser } from "./shop-map-teaser";
import { TrustStrip } from "./trust-strip";
import { WhyTrust } from "./why-trust";

/** Home sections that used to carry partner wording, plus FAQ and "how it works". */
function HomeSections() {
  return (
    <LocationProvider>
      <TrustStrip />
      <ClinicsRow />
      <ShopMapTeaser />
      <HowItWorks />
      <WhyTrust />
      <Faq />
    </LocationProvider>
  );
}

// L1: the clinics row loads real listings after the page opens (synthetic row, no network).
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        rows: [
          { reference: "CLN-ABCDEF", type: "clinic", name: "Test Clinic One", city: "Bhopal" },
        ],
        next: null,
      }),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Home sections are patient-only", () => {
  it("contain no partner or admin wording or links", async () => {
    const { container } = renderWithIntl(<HomeSections />);
    await screen.findByText("Test Clinic One");
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "");
    expect(partnerTextFound(container.textContent ?? "")).toEqual([]);
    expect(partnerHrefsFound(hrefs)).toEqual([]);
  });

  it("keeps the patient meaning of the rewritten copy", async () => {
    renderWithIntl(<HomeSections />);
    expect(
      await screen.findByRole("heading", { name: "Clinics on A-CureXpress" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Listed clinics")).toBeInTheDocument();
    expect(screen.getByText(/See medical shops on a map/)).toBeInTheDocument();
    expect(
      screen.getByText(/Medical shops and pharmacies hold their own licences/),
    ).toBeInTheDocument();
  });
});

import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { RegistrationForm, type ApplicationView } from "./registration-form";

vi.mock("../actions", () => ({ saveSection: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

function app(patch: Partial<ApplicationView> = {}): ApplicationView {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    partner_type: "shop",
    business_name: null,
    description: null,
    website: null,
    contact_name: null,
    contact_designation: null,
    business_mobile: null,
    business_email: null,
    pan_last4: null,
    gstin_last4: null,
    address_line1: null,
    address_line2: null,
    landmark: null,
    city: null,
    state_code: null,
    pincode: null,
    requested_capabilities: [],
    type_details: {},
    ...patch,
  };
}

describe("RegistrationForm (docs/specs/partner-t5-screens.md §7)", () => {
  it("marks required fields with an asterisk and a hidden 'required' word", () => {
    renderWithIntl(<RegistrationForm application={app()} notes={{}} medicineSales={false} />);
    expect(screen.getByLabelText(/Business name/)).toHaveAttribute("aria-required", "true");
    expect(screen.getByText("All fields marked with * are required")).toBeInTheDocument();
  });

  it("counts description characters up to 500", () => {
    renderWithIntl(<RegistrationForm application={app()} notes={{}} medicineSales={false} />);
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: "abc" } });
    expect(screen.getByText("3/500")).toBeInTheDocument();
  });

  it("shows a saved PAN only as the masked last four, with Change", () => {
    renderWithIntl(
      <RegistrationForm
        application={app({ pan_last4: "234F" })}
        notes={{}}
        medicineSales={false}
      />,
    );
    expect(screen.getByText("Saved: XXXXXX234F")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^PAN/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Change" })[0]!);
    expect(screen.getByLabelText(/^PAN/)).toBeInTheDocument();
  });

  it("hides online medicine orders unless the medicineSales flag is on", () => {
    const { unmount } = renderWithIntl(
      <RegistrationForm application={app()} notes={{}} medicineSales={false} />,
    );
    expect(screen.queryByText("I also want to receive online medicine orders")).toBeNull();
    unmount();
    renderWithIntl(<RegistrationForm application={app()} notes={{}} medicineSales />);
    expect(screen.getByText("I also want to receive online medicine orders")).toBeInTheDocument();
  });

  it("shows clinic fields including 'I am not the owner'", () => {
    renderWithIntl(
      <RegistrationForm
        application={app({ partner_type: "clinic" })}
        notes={{}}
        medicineSales={false}
      />,
    );
    expect(screen.getByLabelText(/Clinic registration number/)).toBeInTheDocument();
    expect(screen.getByText("I am not the owner")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Drug licence number/)).toBeNull();
  });

  it("highlights a section the reviewer flagged, with the note", () => {
    renderWithIntl(
      <RegistrationForm
        application={app()}
        notes={{ pan: "Re-enter the licence holder's PAN" }}
        medicineSales={false}
      />,
    );
    expect(screen.getByText("Re-enter the licence holder's PAN")).toBeInTheDocument();
  });
});

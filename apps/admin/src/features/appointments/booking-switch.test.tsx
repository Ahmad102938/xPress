import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { BookingSwitch, bookingSwitchState } from "./booking-switch";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions", () => ({ setBookingOpen: vi.fn() }));

// BP0a B10.2: the card says which of the three things patients need is done, and what to do next.
describe("bookingSwitchState", () => {
  it("maps the database switch and this app's flag to one state", () => {
    expect(bookingSwitchState(true, true)).toBe("open");
    expect(bookingSwitchState(false, true)).toBe("closed");
    expect(bookingSwitchState(false, false)).toBe("blocked");
    expect(bookingSwitchState(true, false)).toBe("mismatch");
  });
});

describe("BookingSwitch", () => {
  it("closed with the flag on: says closed and offers Open booking", () => {
    renderWithIntl(<BookingSwitch open={false} flagOn />);
    expect(screen.getByText("Booking is closed")).toBeInTheDocument();
    expect(screen.getByText("This admin site: on")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open booking" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("closed with the flag off: explains why there is no Open button and how to fix it", () => {
    renderWithIntl(<BookingSwitch open={false} flagOn={false} />);
    expect(screen.getByText("Booking can't be opened yet")).toBeInTheDocument();
    expect(screen.getByText("This admin site: off")).toBeInTheDocument();
    expect(screen.getByText(/Locked until this admin site's setting/)).toBeInTheDocument();
    expect(screen.getByText("After changing it, reload this page.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open booking" })).toBeNull();
  });

  it("open with the flag off: warns the sites may not match and still offers Close booking", () => {
    renderWithIntl(<BookingSwitch open flagOn={false} />);
    expect(screen.getByText("Booking is open, but the sites may not match")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close booking" })).toBeInTheDocument();
  });

  it("never claims to know the patient or partner site's setting", () => {
    renderWithIntl(<BookingSwitch open flagOn />);
    expect(screen.getByText("Can't be checked from this page")).toBeInTheDocument();
    expect(screen.getByText("Partner site: can't be checked from this page")).toBeInTheDocument();
  });

  it("names the local env files only in development", () => {
    const { unmount } = renderWithIntl(<BookingSwitch open={false} flagOn local />);
    expect(screen.getAllByText(/apps\/web\/\.env on this computer/).length).toBeGreaterThan(0);
    unmount();
    renderWithIntl(<BookingSwitch open={false} flagOn />);
    expect(screen.queryByText(/\.env file/)).toBeNull();
    expect(screen.getAllByText(/Environment Variables/).length).toBeGreaterThan(0);
  });
});

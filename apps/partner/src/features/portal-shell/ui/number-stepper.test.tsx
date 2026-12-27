import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/render";
import { NumberStepper } from "./number-stepper";
import { StickySaveBar } from "./save-bar";
import { StatusCell, StatusStrip } from "./status-strip";

function Harness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <NumberStepper
      id="years"
      value={value}
      onChange={setValue}
      min={0}
      max={70}
      decreaseLabel="One year less"
      increaseLabel="One year more"
    />
  );
}

describe("NumberStepper (UI-R1)", () => {
  it("steps within min..max and disables the button at each end", () => {
    render(<Harness initial="69" />);
    const input = screen.getByRole("textbox");
    fireEvent.click(screen.getByRole("button", { name: "One year more" }));
    expect(input).toHaveValue("70");
    expect(screen.getByRole("button", { name: "One year more" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "0" } });
    expect(screen.getByRole("button", { name: "One year less" })).toBeDisabled();
  });

  it("starts from the nearest end when empty, and typing still works", () => {
    render(<Harness initial="" />);
    fireEvent.click(screen.getByRole("button", { name: "One year more" }));
    expect(screen.getByRole("textbox")).toHaveValue("0");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "12" } });
    expect(screen.getByRole("textbox")).toHaveValue("12");
  });
});

describe("StatusStrip (UI-R1)", () => {
  it("is a named region whose cells are headed", () => {
    render(
      <StatusStrip label="Your status">
        <StatusCell title="Verification">x</StatusCell>
        <StatusCell title="Bookings">y</StatusCell>
      </StatusStrip>,
    );
    const region = screen.getByRole("region", { name: "Your status" });
    expect(region).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Verification",
      "Bookings",
    ]);
  });
});

describe("StickySaveBar (UI-R1)", () => {
  it("shows only with unsaved changes (without an observer it shows whenever there are some)", () => {
    renderWithIntl(<StickySaveBar dirty={false} onDiscard={() => {}} formId="f" />);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("with unsaved changes offers Discard and Save for the form", () => {
    renderWithIntl(<StickySaveBar dirty onDiscard={() => {}} formId="f" />);
    expect(screen.getByRole("button", { name: "Save changes" })).toHaveAttribute("form", "f");
    expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument();
  });
});

import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ChipsInput } from "./chips-input";

function Harness({ initial = ["Hindi"] }: { initial?: string[] }) {
  const [values, setValues] = useState(initial);
  return (
    <>
      <ChipsInput
        id="langs"
        values={values}
        onChange={setValues}
        max={10}
        placeholder="Add a language"
        removeLabel={(v) => `Remove ${v}`}
      />
      <output data-testid="values">{values.join("|")}</output>
      <button type="button" onClick={() => setValues(initial)}>
        Discard
      </button>
    </>
  );
}

const input = () => screen.getByPlaceholderText("Add a language");
const values = () => screen.getByTestId("values").textContent;

describe("ChipsInput (UI-R1)", () => {
  it("counts the typed word at once, so Save includes it without leaving the field", () => {
    render(<Harness />);
    fireEvent.change(input(), { target: { value: "Urdu" } });
    expect(values()).toBe("Hindi|Urdu");
    expect(screen.queryByRole("button", { name: "Remove Urdu" })).toBeNull();
    fireEvent.blur(input());
    expect(values()).toBe("Hindi|Urdu");
  });

  it("turns words into chips on a comma or Enter, without duplicates", () => {
    render(<Harness />);
    fireEvent.change(input(), { target: { value: "English, Tamil" } });
    expect(screen.getByRole("button", { name: "Remove English" })).toBeInTheDocument();
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(screen.getByRole("button", { name: "Remove Tamil" })).toBeInTheDocument();
    fireEvent.change(input(), { target: { value: "hindi" } });
    expect(values()).toBe("Hindi|English|Tamil");
    expect(screen.getByRole("button", { name: "Remove Hindi" })).toBeInTheDocument();
  });

  it("removes the last chip with Backspace, and drops a typed word on Discard", () => {
    render(<Harness initial={["Hindi", "English"]} />);
    fireEvent.keyDown(input(), { key: "Backspace" });
    expect(values()).toBe("Hindi");
    fireEvent.change(input(), { target: { value: "Urdu" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(values()).toBe("Hindi|English");
    expect(input()).toHaveValue("");
  });
});

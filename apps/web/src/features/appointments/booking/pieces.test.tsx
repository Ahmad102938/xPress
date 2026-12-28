import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { DayStrip, SlotGroups } from "./slot-picker";
import { slotDays } from "./slots";
import { VisitSummary } from "./visit-summary";

/** UI-P1 §7: the day strip, the grouped free times and the visit summary. Synthetic data. */
const at = (date: string, time: string) => ({
  startsAt: new Date(`${date}T${time}:00+05:30`).toISOString(),
  endsAt: new Date(`${date}T${time}:30+05:30`).toISOString(),
});
const slots = [at("2026-12-28", "10:00"), at("2026-12-28", "17:00"), at("2026-12-30", "12:00")];

describe("DayStrip", () => {
  it("counts the real free times and disables empty days", () => {
    const onChange = vi.fn();
    renderWithIntl(
      <DayStrip
        days={slotDays(slots, "2026-12-28")}
        today="2026-12-28"
        value="2026-12-28"
        onChange={onChange}
      />,
    );
    const group = screen.getByRole("group", { name: "Days" });
    const days = within(group).getAllByRole("radio");
    expect(days).toHaveLength(7);
    expect(days[0]).toBeChecked();
    expect(days[0]).toHaveAccessibleName(/Today.*28 Dec|Today.*Dec 28/);
    expect(days[0]).toHaveAccessibleName(/2 times/);
    expect(days[1]).toBeDisabled();
    expect(days[1]).toHaveAccessibleName(/None/);
    expect(days[2]).toHaveAccessibleName(/1 time$/);
    fireEvent.click(days[2]!);
    expect(onChange).toHaveBeenCalledWith("2026-12-30");
  });
});

describe("SlotGroups", () => {
  it("groups by part of the day in one radio group, 12-hour times", () => {
    const onChange = vi.fn();
    const day = slots.slice(0, 2);
    renderWithIntl(<SlotGroups slots={day} value={day[0]!.startsAt} onChange={onChange} />);
    expect(screen.queryByRole("group", { name: "Afternoon" })).toBeNull();
    const evening = within(screen.getByRole("group", { name: "Evening" })).getByRole("radio");
    expect(evening).toHaveAccessibleName(/^5:00\sPM$/);
    expect(within(screen.getByRole("group", { name: "Morning" })).getByRole("radio")).toBeChecked();
    fireEvent.click(evening);
    expect(onChange).toHaveBeenCalledWith(day[1]!.startsAt);
  });
});

describe("VisitSummary", () => {
  const props = {
    doctor: { reference: "DOC-AAAAAA", name: "Dr Asha Test", verified: false, line: "Cardiology" },
    clinic: { reference: "CLN-AAAAAA", name: "Test Clinic", address: "Main Road, Bhopal" },
    feePaise: 50000,
  };
  it("shows the choice live, in IST, and only the action it is given", () => {
    const { unmount } = renderWithIntl(<VisitSummary {...props} startsAt={null} />);
    expect(screen.getByText("Choose a time")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    renderWithIntl(
      <VisitSummary
        {...props}
        startsAt={slots[0]!.startsAt}
        action={<button type="button">Continue</button>}
      />,
    );
    expect(screen.getByText(/Mon.*28.*10:00\sAM IST/)).toBeInTheDocument();
    expect(screen.getByText("₹500")).toBeInTheDocument();
    expect(screen.getByText("Pay at the clinic")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});

import { fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { DayStrip, SlotGroups, VisitTimes } from "./slot-picker";
import { slotDays } from "./slots";
import { VisitSummary } from "./visit-summary";

/** UI-P1 §7: the day strip, the grouped free times and the visit summary. Synthetic data. */
const at = (date: string, time: string) => ({
  startsAt: new Date(`${date}T${time}:00+05:30`).toISOString(),
  endsAt: new Date(`${date}T${time}:30+05:30`).toISOString(),
});
const slots = [at("2026-12-28", "10:00"), at("2026-12-28", "17:00"), at("2026-12-30", "12:00")];

describe("DayStrip", () => {
  const days = slotDays(slots, "2026-12-28", 14, [
    { date: "2026-12-29", state: "full" },
    { date: "2026-12-31", state: "closed" },
    { date: "2027-01-01", state: "over" },
  ]);
  const strip = () =>
    within(screen.getByRole("group", { name: "Days" })).getAllByRole("radio") as HTMLInputElement[];

  it("seven days with the real number of free times, Full and Closed told apart, each fully named", () => {
    const onChange = vi.fn();
    renderWithIntl(
      <DayStrip days={days} today="2026-12-28" value="2026-12-28" onChange={onChange} />,
    );
    const shown = strip();
    expect(shown).toHaveLength(7);
    expect(shown[0]).toBeChecked();
    expect(shown[0]).toHaveAccessibleName(/^Today, Monday.*December.*, 2 free times$/);
    expect(shown[1]).toHaveAccessibleName(/^Tuesday.*, full$/);
    expect(shown[2]).toHaveAccessibleName(/^Wednesday.*, 1 free time$/);
    expect(shown[3]).toHaveAccessibleName(/^Thursday.*, closed$/);
    expect(shown[4]).toHaveAccessibleName(/^Friday.*, no more times$/);
    expect(screen.getAllByText("Full")).toHaveLength(1);
    expect(screen.getAllByText("Closed")).toHaveLength(1);
    // A day without times can be chosen: the next free time is offered there.
    fireEvent.click(shown[1]!);
    expect(onChange).toHaveBeenCalledWith("2026-12-29");
  });

  it("later and earlier, never before today; paging does not change the choice", () => {
    const onChange = vi.fn();
    renderWithIntl(
      <DayStrip days={days} today="2026-12-28" value="2026-12-28" onChange={onChange} />,
    );
    const earlier = screen.getByRole("button", { name: "Earlier days" });
    fireEvent.click(earlier);
    expect(strip()[0]!.value).toBe("2026-12-28");
    fireEvent.click(screen.getByRole("button", { name: "Later days" }));
    expect(strip().map((d) => d.value)).toEqual(
      [4, 5, 6, 7, 8, 9, 10].map((d) => `2027-01-${String(d).padStart(2, "0")}`),
    );
    expect(strip().some((d) => d.checked)).toBe(false);
    fireEvent.click(earlier);
    expect(strip()[0]).toBeChecked();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("VisitTimes", () => {
  function Picker({ day: first }: { day: string }) {
    const [day, setDay] = useState(first);
    const [time, setTime] = useState<string | null>(null);
    return (
      <VisitTimes
        days={slotDays(slots, "2026-12-28", 14, [{ date: "2026-12-29", state: "full" }])}
        today="2026-12-28"
        day={day}
        startsAt={time}
        clinic="Test Clinic"
        onDay={setDay}
        onTime={setTime}
      />
    );
  }
  it("a full day says so, and Next available goes to that day and time", () => {
    renderWithIntl(<Picker day="2026-12-29" />);
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("All times at Test Clinic are taken that day.");
    fireEvent.click(
      within(notice).getByRole("button", { name: /^Next available: Wed.*12:00\sPM$/ }),
    );
    const time = screen.getByRole("radio", { name: /^12:00\sPM$/ });
    expect(time).toBeChecked();
    expect(time).toHaveFocus();
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("after the last free day, Next available goes back to the earliest free time", () => {
    renderWithIntl(<Picker day="2027-01-05" />);
    expect(screen.getByRole("button", { name: /^Next available: Mon.*10:00\sAM$/ })).toBeVisible();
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

  it("shows six times per part of the day, then the rest, moving to the first new one", () => {
    const many = Array.from({ length: 8 }, (_, i) => at("2026-12-28", `12:${10 + i * 5}`));
    renderWithIntl(<SlotGroups slots={many} value={null} onChange={vi.fn()} />);
    expect(screen.getAllByRole("radio")).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Show more times" }));
    expect(screen.getAllByRole("radio")).toHaveLength(8);
    expect(screen.getAllByRole("radio")[6]).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Show more times" })).toBeNull();
  });
  it("never hides the chosen time", () => {
    const many = Array.from({ length: 8 }, (_, i) => at("2026-12-28", `12:${10 + i * 5}`));
    renderWithIntl(<SlotGroups slots={many} value={many[7]!.startsAt} onChange={vi.fn()} />);
    expect(screen.getAllByRole("radio")[7]).toBeChecked();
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

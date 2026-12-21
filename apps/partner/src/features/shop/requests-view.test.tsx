import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FeedbackProvider } from "@acurexpress/ui";
import { renderWithIntl } from "@/test/render";
import { exampleRequests } from "./examples";
import { RequestsView } from "./requests-view";

const NOW = new Date("2026-12-15T10:00:00+05:30");

function renderExample() {
  return renderWithIntl(
    <FeedbackProvider>
      <RequestsView
        rows={exampleRequests(NOW)}
        initialId="EX-0001"
        today="2026-12-15"
        now={NOW.getTime()}
        example
      />
    </FeedbackProvider>,
  );
}

describe("RequestsView example (S-UI1 §6.5)", () => {
  it("is labelled Example and never shows customer details", () => {
    renderExample();
    expect(screen.getAllByText("Example — not your shop's data").length).toBeGreaterThan(0);
    const panel = screen.getByRole("dialog");
    expect(
      within(panel).getByText("Customer details appear when requests go live."),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /call/i })).toBeNull();
  });

  it("Accept saves nothing: it shows the not-connected notice", async () => {
    renderExample();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Accept request" }),
    );
    expect(
      await screen.findByText("Saving is not switched on yet. Your changes were not saved."),
    ).toBeInTheDocument();
  });
});

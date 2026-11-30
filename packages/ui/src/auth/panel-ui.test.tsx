import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../test/render";
import { AuthErrorTextProvider, ErrorNotice } from "./panel-ui";

describe("ErrorNotice (docs/specs/partner-t5-screens.md §6)", () => {
  it("uses the site's wording from the provider", () => {
    renderWithIntl(
      <AuthErrorTextProvider text={(key) => `site text for ${key}`}>
        <ErrorNotice error="rate_limited" />
      </AuthErrorTextProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("site text for rate_limited");
  });

  it("falls back to the shared generic sentence without a provider", () => {
    renderWithIntl(<ErrorNotice error="rate_limited" />);
    expect(screen.getByRole("alert").textContent).not.toBe("");
    expect(screen.getByRole("alert")).not.toHaveTextContent("rate_limited");
  });

  it("is an empty live region when there is no error", () => {
    renderWithIntl(<ErrorNotice error={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent("");
  });
});

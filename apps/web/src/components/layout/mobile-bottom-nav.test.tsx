import { screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { partnerHrefsFound, partnerTextFound } from "@/test/partner-free";
import { renderWithIntl } from "@/test/render";
import { MobileBottomNav } from "./mobile-bottom-nav";

// Outside the Next router: render links as plain anchors and pretend we are on Home.
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({ href, ...props }: ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...props} />
  ),
}));

const auth = vi.hoisted(() => ({ state: undefined as string | undefined }));
vi.mock("@/features/auth/components/auth-provider", () => ({
  useOptionalAuth: () => ({ session: auth.state ? { state: auth.state } : null }),
}));
// Each test starts as a signed-out visitor (the component remembers the last known state).
beforeEach(() => {
  auth.state = "signed_out";
  renderWithIntl(<MobileBottomNav showShops />).unmount();
  auth.state = undefined;
});

describe("MobileBottomNav", () => {
  it("has only patient tabs, no partner or admin entries", () => {
    const { container } = renderWithIntl(<MobileBottomNav showShops />);
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href") ?? "");
    expect(hrefs).toEqual(["/", "/doctors", "/consult", "/shops", "/account"]);
    expect(partnerHrefsFound(hrefs)).toEqual([]);
    expect(partnerTextFound(container.textContent ?? "")).toEqual([]);
  });

  it("keeps Account a plain /account link; the auth interceptor opens the panel when signed out", () => {
    renderWithIntl(<MobileBottomNav showShops />);
    const account = screen.getByRole("link", { name: "Account" });
    expect(account).toHaveAttribute("href", "/account");
    expect(account).not.toHaveAttribute("aria-current");
  });
});

describe("MobileBottomNav: signed-in tabs", () => {
  const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

  it("shows Home, Find care, Bookings, Shops and Account: five at most, so names are never cut", () => {
    renderWithIntl(<MobileBottomNav variant="patient" showShops />);
    expect(hrefs()).toEqual(["/", "/doctors", "/appointments", "/shops", "/account"]);
    expect(screen.getByRole("link", { name: "Find care" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  });

  it("hides Shops when the shop network is off", () => {
    renderWithIntl(<MobileBottomNav variant="patient" showShops={false} />);
    expect(hrefs()).not.toContain("/shops");
  });
});

describe("MobileBottomNav: the same tabs on every page", () => {
  const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));
  const mine = ["/", "/doctors", "/appointments", "/shops", "/account"];
  const visitor = ["/", "/doctors", "/consult", "/shops", "/account"];

  it("shows the signed-in tabs on public pages", () => {
    auth.state = "signed_in";
    renderWithIntl(<MobileBottomNav showShops />);
    expect(hrefs()).toEqual(mine);
  });

  it("does not flip while a public page is still reading the session, or cannot read it", () => {
    renderWithIntl(<MobileBottomNav variant="patient" showShops />).unmount();
    const { unmount } = renderWithIntl(<MobileBottomNav showShops />);
    expect(hrefs()).toEqual(mine);
    unmount();
    auth.state = "unavailable";
    renderWithIntl(<MobileBottomNav showShops />);
    expect(hrefs()).toEqual(mine);
  });

  it("goes back to the visitor tabs after sign-out and for an unfinished sign-in", () => {
    renderWithIntl(<MobileBottomNav variant="patient" showShops />).unmount();
    for (const state of ["signed_out", "needs_finish", "step_up"]) {
      auth.state = state;
      const { unmount } = renderWithIntl(<MobileBottomNav showShops />);
      expect(hrefs(), state).toEqual(visitor);
      unmount();
    }
  });
});

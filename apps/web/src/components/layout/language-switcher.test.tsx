import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { LanguageSwitcher } from "./language-switcher";

const { ClientLink } = vi.hoisted(() => ({ ClientLink: vi.fn(() => null) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ClientLink,
  usePathname: () => "/doctors",
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
}));

describe("LanguageSwitcher", () => {
  it("uses plain links with the language prefix, never the client router (request loop)", () => {
    renderWithIntl(<LanguageSwitcher />);
    expect(screen.getByRole("link", { name: "EN" })).toHaveAttribute("href", "/en/doctors");
    expect(screen.getByRole("link", { name: "EN" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("link", { name: "हिन्दी" })).toHaveAttribute("href", "/hi/doctors");
    expect(ClientLink).not.toHaveBeenCalled();
  });
});

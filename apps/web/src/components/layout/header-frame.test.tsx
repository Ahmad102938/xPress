import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { HeaderFrame } from "./header-frame";

const scrollTo = (y: number) => {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true });
  fireEvent.scroll(window);
};
const away = () => screen.getByRole("banner").hasAttribute("data-away");

describe("HeaderFrame", () => {
  beforeEach(() => {
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: 5000,
      configurable: true,
    });
    scrollTo(0);
    render(<HeaderFrame>Menu</HeaderFrame>);
    Object.defineProperty(screen.getByRole("banner"), "offsetHeight", { value: 116 });
  });

  it("goes away on the way down and comes back on the way up", () => {
    expect(away()).toBe(false);
    scrollTo(600);
    expect(away()).toBe(true);
    scrollTo(560);
    expect(away()).toBe(false);
  });

  it("ignores wobbles, and always shows at the top", () => {
    scrollTo(600);
    scrollTo(595);
    expect(away()).toBe(true);
    scrollTo(100);
    expect(away()).toBe(false);
  });

  it("ignores the bounce past the end of the page", () => {
    const end = 5000 - window.innerHeight;
    scrollTo(end);
    scrollTo(end + 80);
    scrollTo(end);
    expect(away()).toBe(true);
  });
});

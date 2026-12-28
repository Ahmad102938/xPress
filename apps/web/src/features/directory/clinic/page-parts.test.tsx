import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { PhotoGallery } from "../components/photo-gallery";
import { ActionBar } from "./action-bar";
import type { CardDoctor } from "./card";
import { DoctorList } from "./doctor-list";
import { HoursCard } from "./hours-card";
import { LazyMap } from "./lazy-map";
import { SectionNav } from "./section-nav";

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/clinics/CLN-AAAAAA",
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { loadMaps } = vi.hoisted(() => ({ loadMaps: vi.fn(async () => null) }));
vi.mock("@acurexpress/ui/maps", () => ({ loadMaps }));

/** UI-P1 §6: the clinic page's interactive parts. Synthetic data. */
let observers: { cb: IntersectionObserverCallback; targets: Element[] }[] = [];
beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      private entry: { cb: IntersectionObserverCallback; targets: Element[] };
      constructor(cb: IntersectionObserverCallback) {
        this.entry = { cb, targets: [] };
        observers.push(this.entry);
      }
      observe(el: Element) {
        this.entry.targets.push(el);
      }
      disconnect() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const doctor = (n: number, speciality: string): CardDoctor => ({
  reference: `DOC-AAAAA${n}`,
  name: `Dr Test ${n}`,
  verified: false,
  speciality,
  qualifications: null,
  years: null,
  languages: [],
  feePaise: null,
  week: null,
  next: null,
  action: "none",
});
const list = (doctors: CardDoctor[]) =>
  renderWithIntl(
    <DoctorList doctors={doctors} clinicReference="CLN-AAAAAA" tel={null} today="1" />,
  );

describe("DoctorList", () => {
  it("shows four, then all, and moves focus to the first new doctor", async () => {
    list([1, 2, 3, 4, 5, 6].map((n) => doctor(n, "Cardiology")));
    expect(screen.getAllByRole("article")).toHaveLength(4);
    // One speciality only: nothing to filter.
    expect(screen.queryByRole("group", { name: "Filter by speciality" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 6 doctors" }));
    expect(screen.getAllByRole("article")).toHaveLength(6);
    await waitFor(() => expect(screen.getByRole("link", { name: "Dr Test 5" })).toHaveFocus());
  });
  it("filters by speciality above three doctors", () => {
    list([1, 2, 3, 4].map((n) => doctor(n, n === 4 ? "Pulmonology" : "Cardiology")));
    const filters = screen.getByRole("group", { name: "Filter by speciality" });
    fireEvent.click(within(filters).getByRole("button", { name: "Pulmonology" }));
    expect(within(filters).getByRole("button", { name: "Pulmonology" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getAllByRole("article")).toHaveLength(1);
    fireEvent.click(within(filters).getByRole("button", { name: "All" }));
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });
  it("no filters for three doctors", () => {
    list([1, 2, 3].map((n) => doctor(n, `S${n}`)));
    expect(screen.queryByRole("group", { name: "Filter by speciality" })).toBeNull();
  });
});

describe("photo hero", () => {
  const ids = (n: number) =>
    Array.from({ length: n }, (_, i) => `b1000000-0000-4000-8000-00000000000${i}`);
  const hero = (n: number) => {
    const p = ids(n);
    return renderWithIntl(
      <PhotoGallery
        variant="hero"
        reference="CLN-AAAAAA"
        photoIds={p}
        viewAll={`View all ${n} photos`}
        labels={{
          title: "Photos of the clinic",
          alts: p.map((_, i) => `Photo ${i + 1} of Test`),
          opens: p.map((_, i) => `Open photo ${i + 1} of ${n}`),
          counters: p.map((_, i) => `Photo ${i + 1} of ${n}`),
          previous: "Previous",
          next: "Next",
          close: "Close",
        }}
      />,
    );
  };
  it.each([1, 2, 3, 4, 5, 8])(
    "%i photos: every photo is reachable, only the first is eager",
    (n) => {
      hero(n);
      const images = screen.getAllByRole("img");
      expect(images).toHaveLength(n);
      expect(images.filter((i) => i.getAttribute("loading") === "eager")).toEqual([images[0]]);
      // The byte route, never an optimised copy (C11: a hidden photo stops showing within a minute).
      for (const img of images)
        expect(img.getAttribute("src")).toMatch(/^\/api\/directory\/photo\/CLN-AAAAAA\//);
      expect(screen.queryAllByRole("button", { name: `View all ${n} photos` })).toHaveLength(
        n >= 5 ? 1 : 0,
      );
    },
  );
  it("nothing without photos", () => {
    expect(hero(0).container).toBeEmptyDOMElement();
  });
  it("View all opens the viewer and gets focus back", async () => {
    hero(6);
    const all = screen.getByRole("button", { name: "View all 6 photos" });
    fireEvent.click(all);
    expect(await screen.findByRole("dialog", { name: "Photo 1 of Test" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowLeft" });
    expect(await screen.findByRole("dialog", { name: "Photo 6 of Test" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(all).toHaveFocus());
  });
});

describe("LazyMap", () => {
  it("loads no map until the visitor is near it, then exactly one", async () => {
    renderWithIntl(<LazyMap point={{ id: "a", lat: 23, lng: 77, title: "Test" }} />);
    expect(loadMaps).not.toHaveBeenCalled();
    const { cb } = observers[0]!;
    act(() => cb([{ isIntersecting: false } as IntersectionObserverEntry], {} as never));
    expect(loadMaps).not.toHaveBeenCalled();
    act(() => cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as never));
    await waitFor(() => expect(loadMaps).toHaveBeenCalledTimes(1));
  });
});

describe("SectionNav", () => {
  const sections = [
    { id: "doctors", label: "Doctors" },
    { id: "location", label: "Location" },
  ];
  it("in-page links, the section being read marked", () => {
    renderWithIntl(
      <>
        <SectionNav label="On this page" sections={sections} />
        <div id="doctors" />
        <div id="location" />
      </>,
    );
    const nav = screen.getByRole("navigation", { name: "On this page" });
    const link = (name: string) => within(nav).getByRole("link", { name });
    expect(link("Location")).toHaveAttribute("href", "#location");
    const top = (id: string, y: number) => {
      document.getElementById(id)!.getBoundingClientRect = () => ({ top: y }) as DOMRect;
    };
    top("doctors", -900);
    top("location", 100);
    fireEvent.scroll(window);
    expect(link("Location")).toHaveAttribute("aria-current", "location");
    expect(link("Doctors")).not.toHaveAttribute("aria-current");
    // Back at the top, where no section has been reached yet: the first one again.
    top("doctors", 700);
    top("location", 1700);
    fireEvent.scroll(window);
    expect(link("Doctors")).toHaveAttribute("aria-current", "location");
  });
  it("nothing for a single section", () => {
    const { container } = renderWithIntl(
      <SectionNav label="On this page" sections={sections.slice(0, 1)} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ActionBar (D3)", () => {
  const place = (id: string, bottom: number) => {
    document.getElementById(id)!.getBoundingClientRect = () => ({ bottom }) as DOMRect;
  };
  const show = (over: Partial<React.ComponentProps<typeof ActionBar>> = {}) =>
    renderWithIntl(
      <>
        <div id="page" />
        <div id="hero" />
        <ActionBar
          afterId="hero"
          withinId="page"
          tel="tel:+919811100009"
          directions="https://www.google.com/maps/dir/?api=1&destination=x"
          hasDoctors
          {...over}
        />
        <MobileBottomNav showShops />
      </>,
    );
  const scrollTo = (hero: number, page: number) => {
    place("hero", hero);
    place("page", page);
    fireEvent.scroll(window);
  };
  it("takes the bottom menu's place after the page's own buttons, and gives it back", () => {
    const { unmount } = show();
    const bar = () => screen.queryByRole("group", { name: "Clinic actions" });
    scrollTo(300, 3000);
    expect(bar()).toBeNull();
    expect(document.documentElement.dataset.actionBar).toBeUndefined();
    scrollTo(-10, 3000);
    expect(bar()).toBeInTheDocument();
    expect(document.documentElement.dataset.actionBar).toBe("on");
    expect(screen.getByRole("navigation").className).toContain("[html[data-action-bar]_&]:hidden");
    scrollTo(-3000, 100); // the footer
    expect(bar()).toBeNull();
    expect(document.documentElement.dataset.actionBar).toBeUndefined();
    scrollTo(-10, 3000);
    unmount();
    expect(document.documentElement.dataset.actionBar).toBeUndefined();
  });
  it("without doctors, Call is the main action", () => {
    show({ hasDoctors: false });
    scrollTo(-10, 3000);
    expect(screen.queryByRole("link", { name: "See doctors" })).toBeNull();
    expect(screen.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+919811100009");
  });
});

describe("HoursCard", () => {
  it("status, then the week behind a button on phones, special days in 12-hour time", () => {
    renderWithIntl(
      <HoursCard
        today="1"
        state={{ kind: "open", closesAt: "21:00" }}
        schedule={{
          hours: { "1": [["09:00", "21:00"]] },
          special_days: [
            {
              on_date: "2026-12-31",
              label: "New Year",
              closed: false,
              intervals: [["10:00", "13:00"]],
            },
          ],
        }}
      />,
    );
    const button = screen.getByRole("button", { name: "See all days" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("hours-week")).toHaveClass("max-md:hidden");
    fireEvent.click(button);
    expect(document.getElementById("hours-week")).not.toHaveClass("max-md:hidden");
    expect(screen.getByText(/New Year \(10:00\sAM – 1:00\sPM\)/)).toBeInTheDocument();
  });
  it("hours not listed: asks to call", () => {
    renderWithIntl(<HoursCard today="1" state={{ kind: "unknown" }} schedule={{}} />);
    expect(screen.getByText("Call the clinic to check timings.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

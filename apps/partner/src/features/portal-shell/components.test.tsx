import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { FeedbackProvider } from "@acurexpress/ui";
import { useNotConnected } from "./not-connected";
import type { ShellWorkspace } from "./types";
import { EmptyState } from "./ui/empty-state";
import { StatusBadge } from "./ui/status-badge";
import { WorkspaceSwitcher } from "./workspace-switcher";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/w/sample-shop/shop",
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

const ws = (id: string, name: string, sample: boolean): ShellWorkspace => ({
  id,
  type: "shop",
  doctorMode: null,
  consultMode: null,
  name,
  reference: id.slice(0, 8).toUpperCase(),
  restricted: false,
  sample,
});

describe("StatusBadge", () => {
  it.each(["success", "warning", "danger", "info", "neutral"] as const)(
    "%s always renders an icon and text",
    (tone) => {
      const { container } = renderWithIntl(<StatusBadge tone={tone} label="Label text" />);
      expect(screen.getByText("Label text")).toBeInTheDocument();
      const icon = container.querySelector("svg");
      expect(icon).not.toBeNull();
      expect(icon).toHaveAttribute("aria-hidden", "true");
    },
  );
});

describe("EmptyState", () => {
  it.each(["storefront", "calendar", "mailbox", "wallet", "folder"] as const)(
    "%s has a decorative inline SVG and real text",
    (kind) => {
      const { container } = renderWithIntl(
        <EmptyState illustration={kind} title="Nothing here yet" />,
      );
      expect(container.querySelector(`svg[data-illustration="${kind}"]`)).toHaveAttribute(
        "aria-hidden",
        "true",
      );
      expect(container.querySelector("img, image")).toBeNull();
      expect(screen.getByText("Nothing here yet")).toBeInTheDocument();
    },
  );
});

describe("WorkspaceSwitcher", () => {
  it("lists real workspaces before design samples, and Add another as Soon", async () => {
    const real = [ws("11111111-aaaa", "Real Shop", false)];
    const samples = [
      ws("sample-shop", "Sample Medical Shop", true),
      ws("sample-clinic", "Sample Clinic", true),
    ];
    renderWithIntl(
      <WorkspaceSwitcher current={real[0]!} real={real} samples={samples} variant="card" />,
    );
    const trigger = screen.getByRole("button", { name: /Switch business: Real Shop/ });
    await act(async () => {
      fireEvent.keyDown(trigger, { key: "Enter" });
    });
    const menu = await screen.findByRole("menu");
    const names = within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent ?? "");
    const realAt = names.findIndex((n) => n.includes("Real Shop"));
    const addAt = names.findIndex((n) => n.includes("Add another business"));
    const sampleAt = names.findIndex((n) => n.includes("Sample Medical Shop"));
    expect(realAt).toBeGreaterThanOrEqual(0);
    expect(realAt).toBeLessThan(addAt);
    expect(addAt).toBeLessThan(sampleAt);
    expect(within(menu).getByText("Design samples")).toBeInTheDocument();
    const add = within(menu).getAllByRole("menuitem")[addAt]!;
    expect(add).toHaveAttribute("aria-disabled", "true");
    expect(within(add).getByText("Soon")).toBeInTheDocument();
  });

  it("shows no samples group when there are none (production)", async () => {
    const real = [ws("11111111-aaaa", "Real Shop", false)];
    renderWithIntl(
      <WorkspaceSwitcher current={real[0]!} real={real} samples={[]} variant="card" />,
    );
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("button", { name: /Switch business/ }), { key: "Enter" });
    });
    const menu = await screen.findByRole("menu");
    expect(within(menu).queryByText("Design samples")).toBeNull();
  });
});

describe("notConnected()", () => {
  const fetchSpy = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchSpy);
    fetchSpy.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function SaveButton() {
    const notConnected = useNotConnected();
    return (
      <button type="button" onClick={notConnected}>
        Save changes
      </button>
    );
  }

  it("shows the info toast and makes no network call", async () => {
    renderWithIntl(
      <FeedbackProvider>
        <SaveButton />
      </FeedbackProvider>,
    );
    expect(
      screen.queryByText("Saving is not switched on yet. Your changes were not saved."),
    ).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    });
    expect(
      await screen.findByText("Saving is not switched on yet. Your changes were not saved."),
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("portal features never reach a server action (spec §10)", () => {
  const ROOT = join(__dirname, "..");
  const FOLDERS = ["portal-shell", "shop", "clinic", "doctor", "shared"];
  // The only allowed import of an actions module is the existing sign-out (brief §12), plus the P1
  // real-shop files (docs/specs/shop-partner-p1.md §14.4): they call actions only for a real shop
  // record; sample, clinic and doctor pages still use notConnected() (see forms.test.tsx).
  const ALLOWED = new Set([
    join("portal-shell", "use-sign-out.ts"),
    join("shop", "profile-form.tsx"),
    join("shop", "hours-form.tsx"),
    join("shop", "today-card.tsx"),
    // The Today card's "closed today" call, shared with the status strip (one setTodayClosure call).
    join("shop", "use-today-closure.ts"),
    join("shop", "submit-profile.tsx"),
    join("shop", "change-control.tsx"),
    join("shop", "change-request-panel.tsx"),
    join("shared", "mark-all-read.tsx"),
  ]);
  /** P1 server action modules (one function call each, user session; §14.4). */
  const P1_ACTIONS = new Set([join("shop", "actions.ts"), join("shop", "file-actions.ts")]);

  function files(dir: string): string[] {
    try {
      return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory()
          ? files(path)
          : /\.tsx?$/.test(name) && !/\.test\./.test(name)
            ? [path]
            : [];
      });
    } catch {
      return [];
    }
  }

  it("no file imports an actions module or declares a server function", () => {
    const offenders: string[] = [];
    for (const folder of FOLDERS) {
      for (const file of files(join(ROOT, folder))) {
        const rel = relative(ROOT, file);
        const source = readFileSync(file, "utf8");
        if (!P1_ACTIONS.has(rel) && /["']use server["']/.test(source))
          offenders.push(`${rel}: use server`);
        if (!ALLOWED.has(rel) && /from\s+["'][^"']*\/actions["']/.test(source))
          offenders.push(`${rel}: imports actions`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the sign-out hook imports only signOut", () => {
    const source = readFileSync(join(ROOT, "portal-shell", "use-sign-out.ts"), "utf8");
    expect(source).toMatch(/import \{ signOut \} from "@\/features\/auth\/actions";/);
  });
});

describe("Sidebar (BP0a B3, B9.2)", () => {
  const clinic = (sample: boolean): ShellWorkspace => ({
    ...ws("c1", "Test Clinic", sample),
    type: "clinic",
  });
  const counts = {
    newRequests: 0,
    pendingDoctors: 0,
    consultationsToday: 0,
    appointmentUpdates: 0,
  };

  it("hides sample-only items for a real clinic and keeps them for a sample", async () => {
    const { Sidebar, navItemsFor } = await import("./sidebar");
    expect(navItemsFor(clinic(false)).map((i) => i.key)).not.toContain("clinicServices");
    expect(navItemsFor(clinic(false)).map((i) => i.key)).not.toContain("documents");
    expect(navItemsFor(clinic(true)).map((i) => i.key)).toContain("clinicServices");
    const { container } = renderWithIntl(
      <FeedbackProvider>
        <Sidebar ws={clinic(false)} real={[clinic(false)]} samples={[]} counts={counts} />
      </FeedbackProvider>,
    );
    expect(container.querySelector('a[href="/w/c1/clinic/services"]')).toBeNull();
    expect(container.querySelector('a[href="/w/c1/documents"]')).toBeNull();
    expect(container.querySelector('a[href="/w/c1/clinic/profile"]')).not.toBeNull();
  });

  it("UI-R1: keeps the logo on one line, drops the help box, and marks the page with a filled pill", async () => {
    const { Sidebar } = await import("./sidebar");
    const { container } = renderWithIntl(
      <FeedbackProvider>
        <Sidebar ws={clinic(false)} real={[clinic(false)]} samples={[]} counts={counts} />
      </FeedbackProvider>,
    );
    const aside = container.querySelector("aside")!;
    expect(aside.className).toContain("bg-sidebar");
    const bar = aside.querySelector("div")!;
    // The logo link never shrinks and its name never wraps; the Partners pill stays whole.
    expect(bar.querySelector("a")!.className).toContain("shrink-0");
    expect(
      bar.querySelector("a span span:last-child, a > span > span + span")!.className,
    ).toContain("whitespace-nowrap");
    expect(bar.querySelector("span.rounded-full")!.className).toContain("shrink-0");
    // The large "Need help?" box is gone; Help and support stays a menu item.
    expect(aside.textContent).not.toMatch(/Need help\?/);
    expect(container.querySelector('a[href="/w/c1/help"]')).not.toBeNull();
  });
});

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  finishSignup,
  localSql,
  purgeJourneyUsers,
  resetLimits,
  signInWithEmail,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";

/**
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §13): before/after captures of the shared shell on real
 * doctor, clinic and shop workspaces (one partner owning all three), the chooser and the shared pages.
 * LOCAL stack, synthetic data only. The axe check of the same pages always runs; the captures run only when
 * UI_R1_SNAPSHOT_DIR is set, for example:
 *   UI_R1_SNAPSHOT_DIR=~/acurexpress-ui-snapshots/ui-r1/before pnpm --filter @acurexpress/partner \
 *     exec playwright test -c playwright.journeys.config.ts ui-r1-snapshots.spec.ts
 */
const OUT = process.env.UI_R1_SNAPSHOT_DIR?.replace(/^~/, process.env.HOME ?? "~");
const WIDTHS: readonly number[] = process.env.SNAPSHOT_WIDTHS
  ? process.env.SNAPSHOT_WIDTHS.split(",")
      .map(Number)
      .filter((w) => w >= 320)
  : [375, 768, 1280];

test.describe.configure({ mode: "serial" });

type Kind = "doctor" | "clinic" | "shop";
const pages = {} as Record<Kind, Page>;
const ids = { doctor: "", clinic: "", shop: "" };

/** An approved application of `type` for the user (local seed, as the portal journeys do). */
function approved(
  uid: string,
  type: "shop" | "clinic" | "independent_doctor",
  name: string,
  details = "{}",
) {
  return localSql(`
    with a as (
      insert into public.partner_applications (owner_user_id, partner_type, status, business_name, submitted_at, reviewed_at,
        address_line1, city, state_code, pincode, type_details)
      values ('${uid}', '${type}', 'approved', '${name}', now(), now(), '12 Snapshot Road', 'Bhopal', 'MP', '462001', '${details}')
      returning id
    ), r as (insert into public.user_roles (user_id, role) values ('${uid}', 'partner') on conflict do nothing)
    select id from a;`);
}

/** One partner per type (a partner has one active application). */
async function partner(browser: Browser, kind: Kind): Promise<string> {
  const email = uniqueEmail(`uir1.${kind}`);
  const page = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 } })
  ).newPage();
  await page.goto("/login");
  await signInWithEmail(page, email);
  await finishSignup(page, "Snapshot Partner");
  await page.waitForURL(/\/onboarding/);
  pages[kind] = page;
  return userIdByEmail(email);
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  purgeJourneyUsers();
  resetLimits();
  ids.doctor = approved(
    await partner(browser, "doctor"),
    "independent_doctor",
    "Snapshot Practice",
    '{"full_name":"Snapshot Doctor","qualifications":"MBBS, MD","speciality":"General physician","consult_mode":"both","medical_registration_number":"SNAP-REG-1","state_medical_council":"Test Medical Council"}',
  );
  localSql(`select public.partner_listing_ensure('${ids.doctor}');
    select public.partner_create_doctor_record('${ids.doctor}');
    update public.doctor_profiles set biography = 'Synthetic biography for screenshots.', languages = array['Hindi','English'],
      years_experience = 9 where partner_id = (select id from public.partners where application_id = '${ids.doctor}');`);
  ids.clinic = approved(await partner(browser, "clinic"), "clinic", "Snapshot Clinic");
  localSql(`select public.partner_listing_ensure('${ids.clinic}');
    select public.partner_create_clinic_record('${ids.clinic}');`);
  const shopApp = approved(await partner(browser, "shop"), "shop", "Snapshot Store");
  localSql("select public.partner_backfill_shop_records()");
  ids.shop = localSql(`select id from public.partners where application_id = '${shopApp}'`);
});

test.afterAll(() => purgeJourneyUsers());

const PAGES: Array<{ name: string; as: Kind; path: () => string }> = [
  { name: "doctor-dashboard", as: "doctor", path: () => `/w/${ids.doctor}/doctor` },
  { name: "doctor-profile", as: "doctor", path: () => `/w/${ids.doctor}/doctor/profile` },
  {
    name: "doctor-appointments",
    as: "doctor",
    path: () => `/w/${ids.doctor}/doctor/consultations`,
  },
  { name: "doctor-settings", as: "doctor", path: () => `/w/${ids.doctor}/settings` },
  { name: "doctor-help", as: "doctor", path: () => `/w/${ids.doctor}/help` },
  { name: "clinic-dashboard", as: "clinic", path: () => `/w/${ids.clinic}/clinic` },
  { name: "clinic-profile", as: "clinic", path: () => `/w/${ids.clinic}/clinic/profile` },
  // UI-R2 T4: the other clinic pages.
  { name: "clinic-doctors", as: "clinic", path: () => `/w/${ids.clinic}/clinic/doctors` },
  { name: "clinic-schedule", as: "clinic", path: () => `/w/${ids.clinic}/clinic/schedule` },
  { name: "clinic-team", as: "clinic", path: () => `/w/${ids.clinic}/clinic/team` },
  {
    name: "clinic-appointments",
    as: "clinic",
    path: () => `/w/${ids.clinic}/clinic/appointments`,
  },
  { name: "shop-dashboard", as: "shop", path: () => `/w/${ids.shop}/shop` },
  { name: "shop-profile", as: "shop", path: () => `/w/${ids.shop}/shop/profile` },
  { name: "shop-notifications", as: "shop", path: () => `/w/${ids.shop}/notifications` },
  { name: "workspaces", as: "doctor", path: () => "/workspaces" },
  { name: "legal-terms", as: "doctor", path: () => "/legal/terms" },
];

/**
 * Opens `path` in `locale`. English pages have no prefix, so the remembered language (next-intl's locale
 * cookie, set by an earlier Hindi page) is cleared first, or "English" would come back in Hindi.
 */
async function open(page: Page, locale: "en" | "hi", path: string) {
  if (locale === "en") await page.context().clearCookies({ name: "NEXT_LOCALE" });
  return page.goto(`${locale === "hi" ? "/hi" : ""}${path}`);
}

/** Serious and critical axe findings (WCAG 2.2 AA), as the portal journeys check them. */
async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

test("UI-R1: the shell pages pass axe, with no sideways scroll, in en and hi at 375 and 1280 px", async () => {
  test.setTimeout(600_000);
  for (const locale of ["en", "hi"] as const) {
    for (const { name, as, path } of PAGES) {
      const page = pages[as];
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const response = await open(page, locale, path());
        expect(response?.status() ?? 0, name).toBeLessThan(400);
        await page.waitForLoadState("networkidle");
        expect(await axe(page), `${name} ${locale} ${width}`).toEqual([]);
        // Elements reaching past the right edge (outermost only), named so a failure says where.
        const wide = await page.evaluate(() => {
          if (document.documentElement.scrollWidth <= window.innerWidth) return [];
          const out: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>("body *")) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.right <= window.innerWidth + 0.5) continue;
            if (el.closest(".sr-only")) continue;
            const parent = el.parentElement?.getBoundingClientRect();
            if (parent && parent.right > window.innerWidth + 0.5) continue;
            out.push(
              `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} in ${String(el.parentElement?.className ?? "").slice(0, 60)} "${(el.textContent ?? "").trim().slice(0, 30)}" → ${Math.round(r.right)}`,
            );
          }
          return out.slice(0, 5);
        });
        expect(wide, `${name} ${locale} ${width} scrolls sideways`).toEqual([]);
      }
    }
  }
  for (const page of Object.values(pages)) await page.setViewportSize({ width: 1280, height: 900 });
});

test("capture shell pages in en and hi at 375, 768 and 1280 px", async () => {
  test.skip(!OUT, "UI_R1_SNAPSHOT_DIR not set");
  test.setTimeout(600_000);
  const dir = OUT ?? ".";
  mkdirSync(dir, { recursive: true });
  for (const locale of ["en", "hi"] as const) {
    for (const { name, as, path } of PAGES) {
      const page = pages[as];
      const response = await open(page, locale, path());
      expect(response?.status() ?? 0, name).toBeLessThan(400);
      await page.waitForLoadState("networkidle");
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(150);
        await page.screenshot({
          path: join(dir, `${name}.${locale}.${width}.png`),
          fullPage: true,
        });
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    }
  }
});

test("capture the doctor profile's states: unsaved, leave guard, request dialog", async () => {
  test.skip(!OUT, "UI_R1_SNAPSHOT_DIR not set");
  test.setTimeout(300_000);
  const dir = OUT ?? ".";
  const page = pages.doctor;
  for (const locale of ["en", "hi"] as const) {
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, locale, `/w/${ids.doctor}/doctor/profile`);
      await page.waitForLoadState("networkidle");
      const shot = (state: string) =>
        page.screenshot({ path: join(dir, `doctor-profile-${state}.${locale}.${width}.png`) });
      await page.locator("textarea").first().fill("Synthetic biography, edited.");
      await shot("unsaved");
      await page.locator("textarea").first().scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(150);
      await shot("unsaved-top");
      await page.locator("a[href$='/doctor/consultations']:visible").first().click();
      await page.getByRole("alertdialog").waitFor();
      await shot("leave");
      await page.keyboard.press("Escape");
      await page.reload();
      await page.waitForLoadState("networkidle");
      await page.locator("tbody button").first().click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await dialog.locator("input[type=file]").setInputFiles({
        name: "identity-proof.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
      });
      await shot("request");
      await dialog.locator("input:not([type=file])").first().fill("");
      await dialog.locator("button[type=submit]").click();
      await page.waitForTimeout(200);
      await shot("request-error");
      await page.keyboard.press("Escape");
      await page.locator("tbody tr").last().locator("button").click();
      await page.getByRole("dialog").waitFor();
      await shot("request-mode");
      await page.keyboard.press("Escape");
    }
  }
});

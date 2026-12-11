import { describe, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";
import hi from "@/i18n/messages/hi.json";

/**
 * Forbidden-copy guard (docs/specs/shop-partner-p1.md §2.2, §2.3, §17.3): no in-scope shop text may say or
 * imply that a shop sells, stores, dispenses, delivers or lists medicines, or is visible to patients.
 * Scans the VALUES of the namespaces below in en and hi; on a match it prints the key, never the value.
 */
type Tree = { [key: string]: string | Tree };

const SCANNED = [
  "portal.shop",
  "portal.checklist",
  "portal.profileState",
  "portal.notifications.kinds",
  "portal.documentsPage",
  "portal.dash.checklistSubtitleShop",
  "portal.restricted",
];

/**
 * The §2.2 technical allow-list: Seed 1 text that P1 keeps exactly as it is and never shows on a real
 * shop page. L2 (profile Services, Stock, map and preview blocks), L4 (checklist steps services, stock,
 * payout, and the clinic and doctor `agreement` step) and the Seed 1 pages that stay as they are for real
 * shops too (shop/requests, shop/services).
 */
const ALLOWED_PREFIXES = [
  "portal.shop.requests.",
  "portal.shop.services.",
  "portal.checklist.services.",
  "portal.checklist.stock.",
  "portal.checklist.payout.",
  "portal.checklist.agreement.",
  "portal.shop.profile.sections.services",
  "portal.shop.profile.sections.stock",
  "portal.shop.profile.stock",
  "portal.shop.profile.map",
  "portal.shop.profile.preview",
  "portal.shop.profile.services",
  "portal.shop.profile.manageServices",
  // L1 (docs/specs/listing-l1-public-directory.md §7): approved shops ARE in the patient directory now;
  // only these status lines say so.
  "portal.shop.directory.",
  // L2 (docs/specs/listing-l2-partner-pins.md): the map pin decision notices.
  "portal.notifications.kinds.location_approved.",
  "portal.notifications.kinds.location_rejected.",
];

/**
 * Seed 1 strings §14.6 used to reword in place. On the owner's decision (2026-12-08) they keep their
 * original text for sample pages, and real shops read new keys (…Real, checklist.verifiedAddress), which
 * this test scans. Exact keys, so the Real variants are never skipped.
 */
const SAMPLE_ONLY_KEYS = new Set([
  "portal.shop.profile.intro",
  "portal.shop.profile.primaryPhoneHint",
  "portal.shop.profile.descriptionHint",
  "portal.checklist.address.label",
  "portal.shop.hours.intro",
  "portal.shop.hours.tempBody",
  "portal.shop.hours.tempNote",
  "portal.shop.hours.tempInfo",
  "portal.shop.hours.previewListing",
  "portal.shop.hours.tip1",
  "portal.shop.hours.tip2",
  "portal.shop.dashboard.liveNote",
  "portal.shop.dashboard.tempClosedHint",
  "portal.restricted.title",
  "portal.documentsPage.intro",
]);

const ENGLISH = [
  "medicine",
  "stock",
  "inventory",
  "dispens",
  "deliver",
  "pickup",
  "dispatch",
  "fulfil",
  "order",
  "patients? (can|will) (see|find)",
  "visible to",
  "listed",
  "listing",
  "map",
  "earning",
  "payout",
  "settlement",
].map((p) => new RegExp(`\\b${p}`, "i"));
const HINDI = ["दवा", "दवाई", "स्टॉक", "डिलीवरी", "ऑर्डर", "मरीज़ों को दिख", "सूची में"];

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [[path, value] as [string, string]] : leaves(value, path);
  });
}

function offenders(messages: Tree): string[] {
  return leaves(messages)
    .filter(([key]) => SCANNED.some((s) => key === s || key.startsWith(`${s}.`)))
    .filter(([key]) => !ALLOWED_PREFIXES.some((p) => key.startsWith(p)))
    .filter(([key]) => !SAMPLE_ONLY_KEYS.has(key))
    .filter(
      ([, value]) => ENGLISH.some((re) => re.test(value)) || HINDI.some((w) => value.includes(w)),
    )
    .map(([key]) => key);
}

describe("shop copy (§17.3)", () => {
  it.each([
    ["en", en],
    ["hi", hi],
  ] as const)("%s: no in-scope shop text matches a forbidden pattern", (_lang, messages) => {
    expect(offenders(messages as unknown as Tree)).toEqual([]);
  });

  it("the guard catches a forbidden word (self-test)", () => {
    expect(
      offenders({ portal: { shop: { profile: { introReal: "Patients can find your shop" } } } }),
    ).toEqual(["portal.shop.profile.introReal"]);
    expect(offenders({ portal: { profileState: { x: { body: "दवा की सूची में" } } } })).toEqual([
      "portal.profileState.x.body",
    ]);
  });

  it("the real-shop wording exists in both languages for every sample-only key", () => {
    const target = (key: string) =>
      key === "portal.checklist.address.label"
        ? "portal.checklist.verifiedAddress.label"
        : key === "portal.shop.dashboard.liveNote" || key === "portal.restricted.title"
          ? null
          : `${key}Real`;
    for (const key of SAMPLE_ONLY_KEYS) {
      const path = target(key);
      if (!path) continue;
      for (const messages of [en, hi] as unknown as Tree[]) {
        const value = path
          .split(".")
          .reduce<Tree | string | undefined>(
            (node, part) => (typeof node === "object" ? node[part] : undefined),
            messages,
          );
        expect(typeof value, path).toBe("string");
      }
    }
  });
});

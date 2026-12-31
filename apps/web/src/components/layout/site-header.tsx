import { getLocale, getTranslations } from "next-intl/server";
import { cn, Logo } from "@acurexpress/ui";
import { getPathname, Link } from "@/i18n/navigation";
import type { Flags } from "@acurexpress/core";
import { sampleClinics, sampleDoctors, specialities } from "@/lib/mock";
import { HeaderAuth } from "@/features/auth/components/header-auth";
import { LanguageSwitcher } from "./language-switcher";
import { CartButton } from "./cart-button";
import { HeaderFrame } from "./header-frame";
import { HeaderMenuRow, HeaderPhoneActions } from "./header-menu";
import { headerMenu } from "@/config/header-menu";
import { LocationPicker } from "./location-picker";
import { SearchBar, type SearchSuggestionGroup } from "./search-bar";

async function buildSuggestionGroups(flags: Flags): Promise<SearchSuggestionGroup[]> {
  const locale = await getLocale();
  const t = await getTranslations("search");
  const tSpeciality = await getTranslations("specialities.names");
  const path = (href: Parameters<typeof getPathname>[0]["href"]) => getPathname({ href, locale });

  const groups: SearchSuggestionGroup[] = [
    {
      id: "specialities",
      label: t("groupSpecialities"),
      items: specialities.map((s) => ({
        id: `speciality-${s.slug}`,
        label: tSpeciality(s.slug),
        href: path({ pathname: "/doctors", query: { speciality: s.slug } }),
      })),
    },
    {
      id: "doctors",
      label: t("groupDoctors"),
      items: sampleDoctors.map((d) => ({
        id: d.id,
        label: d.name,
        href: path({ pathname: "/doctors", query: { q: d.name } }),
      })),
    },
    {
      id: "clinics",
      label: t("groupClinics"),
      items: sampleClinics.map((c) => ({
        id: c.id,
        label: c.name,
        href: path({ pathname: "/clinics", query: { q: c.name } }),
      })),
    },
  ];

  // Medicines appear in suggestions only when medicine sales are switched on (hard rule 11).
  if (flags.medicineSales) {
    groups.push({
      id: "medicines",
      label: t("groupMedicines"),
      items: [
        {
          id: "medicines-search",
          label: t("medicinesHint"),
          href: path("/medicines"),
          appendQuery: true,
          alwaysShow: true,
        },
      ],
    });
  }
  return groups;
}

export async function SiteHeader({ flags }: { flags: Flags }) {
  const t = await getTranslations("header");
  const locale = await getLocale();
  const groups = await buildSuggestionGroups(flags);
  const menu = headerMenu(flags);
  const searchAction = getPathname({ href: "/doctors", locale });

  return (
    <HeaderFrame>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-1 px-4 pt-1 pb-2 md:flex-nowrap md:gap-4 md:gap-y-2 md:py-2">
        {/* Accessible name = visible logo text (+ tagline on large screens), WCAG 2.5.3. */}
        <Link href="/" className="inline-flex min-h-11 flex-col justify-center rounded-md">
          {/* Below lg the mark only (Apollo-style, room for the location and search); the name stays readable. */}
          <Logo
            className="shrink-0"
            textClassName="sr-only lg:not-sr-only max-md:group-data-compact/header:not-sr-only"
          />
          <span className="hidden pl-8.5 text-[13px] leading-tight text-body xl:block">
            {t("tagline")}
          </span>
        </Link>

        <LocationPicker variant="desktop" className="hidden md:inline-flex" />
        {/* Phones: "Deliver to / place" beside the logo mark in the top row (Apollo-style). */}
        <LocationPicker
          variant="mobile"
          className="order-1 min-w-0 flex-1 group-data-compact/header:hidden md:hidden"
        />
        <HeaderPhoneActions items={menu} />

        <SearchBar
          action={searchAction}
          groups={groups}
          includesMedicines={flags.medicineSales}
          className={cn(
            "order-4 min-w-0 flex-1 max-md:group-data-compact/header:hidden md:order-none md:basis-auto",
            flags.medicineSales ? "basis-[calc(100%-3.5rem)]" : "basis-full",
          )}
        />

        {/* Phones: the cart sits beside the search box (Apollo-style); desktop: top right. */}
        {flags.medicineSales ? (
          <CartButton className="order-5 group-data-compact/header:hidden md:hidden" />
        ) : null}

        <div className="order-2 ml-auto flex items-center gap-1 max-md:group-data-compact/header:hidden md:order-none md:ml-0">
          <LanguageSwitcher />
          {flags.medicineSales ? <CartButton className="hidden md:inline-flex" /> : null}
          <HeaderAuth />
        </div>
      </div>
      <HeaderMenuRow items={menu} />
    </HeaderFrame>
  );
}

import type { Metadata } from "next";
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  Building2,
  Camera,
  Check,
  CircleCheck,
  Clock,
  GraduationCap,
  IdCard,
  Image as ImageIcon,
  Lock,
  Pill,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
  Store,
  UploadCloud,
  UserPlus,
} from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { cn, Rings } from "@acurexpress/ui";
import { company } from "@/config/company";
import { LANDING_SECTIONS, signupHrefFor } from "@/config/landing";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { siteUrl } from "@/lib/site-url";
import { GetArt, MapLines, TypeArt } from "@/components/landing/art";
import { BrandText } from "@/components/landing/brand-text";
import { HeroCarousel } from "@/components/landing/hero-carousel";
import { TYPE_THEME } from "@/components/landing/type-theme";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "metadata" });
  const canonical = locale === "hi" ? `${siteUrl()}/hi` : siteUrl();
  return {
    title: { absolute: t("title") },
    description: t("description"),
    alternates: { canonical, languages: { en: siteUrl(), hi: `${siteUrl()}/hi` } },
    openGraph: {
      title: t("title"),
      description: t("description"),
      url: canonical,
      type: "website",
      siteName: t("title"),
    },
    // The only indexable page on the partner site.
    robots: { index: true, follow: true },
  };
}

const HOW_ICONS = { s1: UserPlus, s2: UploadCloud, s3: ShieldCheck, s4: BadgeCheck } as const;
const NEED_ICONS = {
  idProof: IdCard,
  drugLicence: Pill,
  shopRegistration: Store,
  clinicCertificate: Building2,
  medicalRegistration: Stethoscope,
  qualification: GraduationCap,
  logo: ImageIcon,
  shopPhoto: Camera,
} as const;
const TRUST = [
  { key: "reviewed", icon: ShieldCheck },
  { key: "private", icon: Lock },
  { key: "listing", icon: SlidersHorizontal },
  { key: "time", icon: Clock },
] as const;

const container = "mx-auto max-w-7xl px-4 sm:px-6";
const card = "rounded-2xl border border-line bg-panel shadow-[var(--shadow-panel)]";
const primaryCta =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 font-semibold text-deep-blue shadow-sm hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-deep-blue focus-visible:outline-none";
const secondaryCta =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/60 px-6 font-semibold text-white hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none";

/** Section title, left-aligned and sized like the hero headline. */
function SectionHeading({
  id,
  title,
  subtitle,
  onDark = false,
}: {
  id: string;
  title: string;
  subtitle: string;
  onDark?: boolean;
}) {
  return (
    <div>
      <h2
        id={id}
        className={cn(
          "text-2xl leading-tight font-extrabold tracking-tight text-balance sm:text-4xl",
          onDark ? "text-white" : "text-ink",
        )}
      >
        {title}
      </h2>
      <p className={cn("mt-2 max-w-xl sm:text-lg", onDark ? "text-white/90" : "text-body")}>
        {subtitle}
      </p>
    </div>
  );
}

/** Partner landing (static; docs/specs/partner-t5-screens.md §10). Reads no session and no database. */
export default async function LandingPage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("landing");
  const tTypes = await getTranslations("partnerTypes");
  const flags = getFlags();
  const days = company.reviewWorkingDays;

  return (
    <>
      {/* Hero: one slide per partner type; the three types are always visible. */}
      <HeroCarousel
        slides={LANDING_SECTIONS.who.map(({ type, key }) => ({
          key,
          tab: t(`hero.slides.${key}.tab`),
          tabShort: t(`hero.slides.${key}.tabShort`),
          badge: t(`hero.slides.${key}.badge`),
          title: t(`hero.slides.${key}.title`),
          body: t(`hero.slides.${key}.body`),
          cta: t(`hero.slides.${key}.cta`),
          href: signupHrefFor(type),
          mockName: t(`hero.slides.${key}.mockName`),
          mockChip: t(`hero.slides.${key}.mockChip`),
          mockAction: t(`hero.slides.${key}.mockAction`),
        }))}
        labels={{
          identity: t("hero.identity"),
          typesLabel: t("hero.typesLabel"),
          carouselLabel: t("hero.carouselLabel"),
          slideOf: t.raw("hero.slideOf") as string,
          pause: t("hero.pause"),
          play: t("hero.play"),
          prev: t("hero.prev"),
          next: t("hero.next"),
          login: t("hero.login"),
          note: t("hero.note"),
          reviewed: t("hero.mockReviewed"),
          nearby: t("hero.mockNearby"),
          illustration: t("hero.mockNote"),
        }}
      />

      {/* Trust strip */}
      <section
        aria-label={t("trust.label")}
        className={cn(container, "relative z-10 -mt-14 md:-mt-16")}
      >
        <div className={cn(card, "p-4 sm:p-6")}>
          {/* Phones only: the hero's h1 shown as this card's title (hidden from screen readers, which
            already read the h1). */}
          <p
            aria-hidden="true"
            className="mb-3.5 border-b border-line pb-3.5 text-center text-lg leading-snug font-bold text-balance text-ink sm:hidden md:mb-5 md:pb-5"
          >
            <BrandText text={t("hero.identity")} />
          </p>
          <ul className="grid gap-3.5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
            {TRUST.map(({ key, icon: Icon }) => (
              <li key={key} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                >
                  <Icon className="size-5" />
                </span>
                <div>
                  <p className="font-bold text-ink">{t(`trust.${key}.title`, { days })}</p>
                  <p className="mt-0.5 text-sm text-body">{t(`trust.${key}.body`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Who can join: each type keeps its hero colour */}
      <section
        id="who"
        aria-labelledby="who-title"
        className={cn(container, "scroll-mt-20 py-9 sm:py-20")}
      >
        <SectionHeading id="who-title" title={t("who.title")} subtitle={t("who.subtitle")} />
        <ul className="mt-5 grid gap-3.5 sm:mt-10 md:gap-5 lg:grid-cols-3 lg:gap-6">
          {LANDING_SECTIONS.who.map(({ type, key }) => {
            const theme = TYPE_THEME[key];
            return (
              <li
                key={key}
                className={cn(card, "flex flex-col overflow-hidden sm:flex-row lg:flex-col")}
              >
                <div
                  className={cn(
                    "relative min-h-40 overflow-hidden bg-gradient-to-br p-4 text-white sm:w-72 sm:shrink-0 sm:p-6 lg:w-auto",
                    theme.gradient,
                  )}
                >
                  <MapLines />
                  <div className="relative max-w-[58%]">
                    <h3 className="text-xl leading-tight font-extrabold tracking-tight text-white">
                      {t(`who.${key}.title`)}
                    </h3>
                    <p className="mt-1.5 text-sm text-white/90">{t(`who.${key}.sub`)}</p>
                  </div>
                  <TypeArt type={key} />
                </div>
                <div className="flex flex-1 flex-col p-4 sm:p-6">
                  <ul className="flex-1 space-y-3 text-body">
                    {(["b1", "b2", "b3"] as const).map((b) => (
                      <li key={b} className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full",
                            theme.tile,
                          )}
                        >
                          <Check className="size-3" strokeWidth={3} />
                        </span>
                        {t(`who.${key}.${b}`)}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href={signupHrefFor(type)}
                    className={cn(
                      "mt-4 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-center leading-tight font-semibold text-white focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none sm:self-start md:mt-6 lg:self-stretch lg:px-2 xl:px-5",
                      theme.button,
                    )}
                  >
                    {t(`who.${key}.cta`)}
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* How it works: the hero's dashed route, from sign-up to live */}
      <section
        id="how"
        aria-labelledby="how-title"
        className="relative scroll-mt-16 overflow-hidden bg-gradient-to-br from-sidebar via-navy to-deep-blue text-white"
      >
        <Rings />
        <div className={cn(container, "relative py-9 sm:py-20")}>
          <SectionHeading
            id="how-title"
            title={t("how.title")}
            subtitle={t("how.subtitle")}
            onDark
          />
          <ol className="relative mt-5 grid md:mt-12 md:grid-cols-4 md:gap-6">
            <svg
              aria-hidden="true"
              viewBox="0 0 1000 80"
              preserveAspectRatio="none"
              className="absolute inset-x-0 -top-3 hidden h-20 w-full md:block"
            >
              <path
                d="M28 40 C 90 -8, 200 -8, 270 40 S 450 88, 520 40 S 700 -8, 775 40"
                fill="none"
                stroke="white"
                strokeOpacity="0.5"
                strokeWidth="2"
                strokeDasharray="5 7"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {LANDING_SECTIONS.how.map((step, index) => {
              const Icon = HOW_ICONS[step];
              const last = index === LANDING_SECTIONS.how.length - 1;
              return (
                <li
                  key={step}
                  className="relative flex gap-3.5 pb-5 last:pb-0 md:block md:gap-5 md:pb-0"
                >
                  {!last && (
                    <span
                      aria-hidden="true"
                      className="absolute top-14 bottom-0 left-7 -ml-px border-l-2 border-dashed border-white/40 md:hidden"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative inline-flex size-14 shrink-0 items-center justify-center rounded-2xl shadow-lg",
                      last ? "bg-brand-green text-white" : "bg-white text-deep-blue",
                    )}
                  >
                    <Icon className="size-6" />
                  </span>
                  <div className="pt-0.5 md:pt-5">
                    <h3 className="text-lg leading-snug font-bold text-white">
                      {index + 1}. {t(`how.${step}.title`)}
                    </h3>
                    <p className="mt-1 max-w-64 text-white/85">{t(`how.${step}.body`)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="mt-5 flex items-start gap-2 text-sm text-white/90 md:mt-12">
            <Bookmark aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {t("how.saveNote")}
          </p>
        </div>
      </section>

      {/* What you will need: a friendly checklist only. File types and sizes are shown on the
          Documents step, where they are needed. */}
      <section
        id="need"
        aria-labelledby="need-title"
        className={cn(container, "scroll-mt-20 py-9 sm:py-20")}
      >
        <SectionHeading id="need-title" title={t("need.title")} subtitle={t("need.intro")} />
        <ul className="mt-5 grid gap-3.5 sm:mt-10 md:grid-cols-3 md:gap-5 lg:gap-6">
          {LANDING_SECTIONS.who.map(({ type, key }) => {
            const { icon: Icon, tile } = TYPE_THEME[key];
            return (
              <li
                key={type}
                className="relative rounded-2xl rounded-tr-none border border-line bg-panel p-4 shadow-[var(--shadow-panel)] md:p-5 lg:p-6"
              >
                {/* Folded paper corner */}
                <span
                  aria-hidden="true"
                  className="absolute -top-px -right-px size-9 rounded-bl-lg bg-[linear-gradient(to_top_right,var(--tint-blue-strong)_50%,var(--page-bg)_50%)]"
                />
                <h3 className="flex items-center gap-3 pr-8 text-lg leading-snug font-bold text-ink">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "inline-flex size-11 shrink-0 items-center justify-center rounded-xl",
                      tile,
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  {tTypes(type)}
                </h3>
                <ul className="mt-3 divide-y divide-dashed divide-line border-t border-dashed border-line text-ink md:mt-4">
                  {LANDING_SECTIONS.need[key].map((item) => {
                    const ItemIcon = NEED_ICONS[item];
                    return (
                      <li key={item} className="flex min-h-12 items-center gap-3 py-2">
                        <ItemIcon aria-hidden="true" className="size-5 shrink-0 text-muted" />
                        {t(`need.items.${item}`)}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 flex items-start gap-2 text-sm text-body md:mt-6">
          <Camera aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-blue" />
          {t("need.photoTip")}
        </p>
      </section>

      {/* What you get */}
      <section aria-labelledby="get-title" className="bg-panel py-9 sm:py-20">
        <div className={container}>
          <SectionHeading id="get-title" title={t("get.title")} subtitle={t("get.subtitle")} />
          <ul className="mt-5 grid gap-x-6 gap-y-6 sm:mt-10 md:grid-cols-3 md:gap-y-10">
            {LANDING_SECTIONS.get
              .filter((item) => item !== "orders" || flags.medicineSales)
              .map((item) => (
                <li key={item}>
                  <GetArt item={item} />
                  <h3 className="mt-3.5 text-lg leading-snug font-bold text-ink md:mt-5">
                    {t(`get.${item}`)}
                  </h3>
                  <p className="mt-1 text-body">{t(`get.${item}Body`)}</p>
                  <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-green-ink">
                    <BadgeCheck aria-hidden="true" className="size-4" />
                    {t("get.badge")}
                  </p>
                </li>
              ))}
          </ul>
        </div>
      </section>

      {/* Documents stay private */}
      <section aria-labelledby="safe-title" className={cn(container, "py-9 sm:py-20")}>
        <div
          className={cn(
            card,
            "grid overflow-hidden md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]",
          )}
        >
          <div
            aria-hidden="true"
            className={cn(
              "relative flex min-h-52 items-center justify-center overflow-hidden bg-gradient-to-br",
              TYPE_THEME.doctor.gradient,
            )}
          >
            <Rings />
            {/* Papers held behind a lock */}
            <span className="relative block h-32 w-44">
              <span className="absolute top-1 left-3 block h-28 w-22 -rotate-12 rounded-lg bg-white/35" />
              <span className="absolute top-1 right-3 block h-28 w-22 rotate-12 rounded-lg bg-white/35" />
              <span className="absolute inset-x-0 top-0 mx-auto block h-30 w-24 space-y-2 rounded-lg bg-white p-3 shadow-xl">
                <span className="block h-1.5 w-2/3 rounded-full bg-line-strong/60" />
                <span className="block h-1.5 rounded-full bg-line" />
                <span className="block h-1.5 rounded-full bg-line" />
              </span>
              <span className="absolute inset-x-0 -bottom-3 mx-auto inline-flex size-16 items-center justify-center rounded-2xl bg-brand-green text-white shadow-lg ring-4 ring-white">
                <Lock className="size-7" />
              </span>
            </span>
          </div>
          <div className="p-4 sm:p-10">
            <h2
              id="safe-title"
              className="text-2xl leading-tight font-extrabold tracking-tight text-balance text-ink sm:text-4xl"
            >
              {t("safe.title")}
            </h2>
            <ul className="mt-3.5 space-y-3 text-body md:mt-5">
              {(["b1", "b2", "b3"] as const).map((b) => (
                <li key={b} className="flex items-start gap-3">
                  <CircleCheck
                    aria-hidden="true"
                    className="mt-0.5 size-5 shrink-0 text-brand-green"
                  />
                  {t(`safe.${b}`)}
                </li>
              ))}
            </ul>
            <Link
              href="/legal/privacy"
              className="mt-3.5 inline-flex min-h-11 items-center gap-1.5 font-semibold text-brand-blue underline-offset-4 hover:underline md:mt-5"
            >
              {t("safe.link")}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" aria-labelledby="faq-title" className="scroll-mt-16 bg-panel py-9 sm:py-20">
        <div
          className={cn(
            container,
            "grid gap-5 md:gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-12",
          )}
        >
          <SectionHeading id="faq-title" title={t("faq.title")} subtitle={t("faq.subtitle")} />
          <div className="divide-y divide-line border-y border-line">
            {LANDING_SECTIONS.faq.map(({ q, a }, index) => (
              <details key={q} open={index === 0} className="group">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-lg py-4 text-lg leading-snug font-semibold text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                  {t(`faq.${q}`)}
                  <span
                    aria-hidden="true"
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-tint-blue text-deep-blue transition-transform group-open:rotate-45 group-open:bg-deep-blue group-open:text-white motion-reduce:transition-none"
                  >
                    <Plus className="size-5" />
                  </span>
                </summary>
                <p className="max-w-prose pr-12 pb-3.5 text-body md:pb-5">
                  {t(`faq.${a}`, { days })}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing call to action */}
      <section
        aria-labelledby="cta-title"
        className="relative overflow-hidden bg-gradient-to-br from-deep-blue via-[#0b3bc4] to-brand-blue text-white"
      >
        <Rings />
        <div className="relative mx-auto max-w-3xl px-4 py-9 text-center sm:px-6 sm:py-20">
          <div aria-hidden="true" className="mb-4 flex justify-center -space-x-2 md:mb-6">
            {LANDING_SECTIONS.who.map(({ key }) => {
              const { icon: Icon, accent } = TYPE_THEME[key];
              return (
                <span
                  key={key}
                  className={cn(
                    "inline-flex size-14 items-center justify-center rounded-2xl bg-white shadow-lg ring-4 ring-[#0b3bc4]",
                    accent,
                  )}
                >
                  <Icon className="size-6" />
                </span>
              );
            })}
          </div>
          <h2
            id="cta-title"
            className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl"
          >
            {t("cta.title")}
          </h2>
          <p className="mt-3 text-lg text-sky-100">{t("cta.body")}</p>
          <div className="mt-5 grid gap-3 sm:flex sm:justify-center md:mt-8">
            <Link href="/signup" className={primaryCta}>
              {t("cta.register")}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link href="/login" className={secondaryCta}>
              {t("cta.login")}
            </Link>
          </div>
          <p className="mt-4 inline-flex items-center gap-2 text-sm text-sky-100 md:mt-6">
            <ShieldCheck aria-hidden="true" className="size-4" />
            {t("cta.note")}
          </p>
        </div>
      </section>
    </>
  );
}

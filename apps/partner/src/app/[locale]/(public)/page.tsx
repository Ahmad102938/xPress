import type { Metadata } from "next";
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  Building2,
  Camera,
  CalendarCheck,
  CircleCheck,
  Clock,
  LayoutDashboard,
  Lock,
  PackageCheck,
  ReceiptText,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
  Store,
  UploadCloud,
  UserPlus,
} from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
import { company } from "@/config/company";
import { LANDING_SECTIONS, signupHrefFor } from "@/config/landing";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { siteUrl } from "@/lib/site-url";
import { HeroCarousel } from "@/components/landing/hero-carousel";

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

const TYPE_ICONS = { shop: Store, clinic: Building2, doctor: Stethoscope } as const;
const TYPE_ACCENTS = {
  shop: "border-t-brand-blue",
  clinic: "border-t-teal",
  doctor: "border-t-brand-green",
} as const;
const HOW_ICONS = { s1: UserPlus, s2: UploadCloud, s3: ShieldCheck, s4: BadgeCheck } as const;
const GET_ICONS = {
  appointments: CalendarCheck,
  orders: PackageCheck,
  dashboard: LayoutDashboard,
  statements: ReceiptText,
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

function SectionHeading({
  id,
  title,
  subtitle,
  center = true,
}: {
  id: string;
  title: string;
  subtitle?: string;
  center?: boolean;
}) {
  return (
    <div className={cn(center && "text-center")}>
      <h2 id={id} className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
        {title}
      </h2>
      {subtitle && <p className="mt-2 text-body">{subtitle}</p>}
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
        <ul className={cn(card, "grid gap-6 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-4")}>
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
      </section>

      {/* Who can join */}
      <section
        id="who"
        aria-labelledby="who-title"
        className={cn(container, "scroll-mt-20 py-16 sm:py-20")}
      >
        <SectionHeading id="who-title" title={t("who.title")} subtitle={t("who.subtitle")} />
        <ul className="mt-10 grid gap-6 md:grid-cols-3">
          {LANDING_SECTIONS.who.map(({ type, key }) => {
            const Icon = TYPE_ICONS[key];
            return (
              <li key={key} className={cn(card, "flex flex-col p-5 sm:p-6")}>
                <div
                  aria-hidden="true"
                  className="flex h-32 items-center justify-center rounded-xl bg-gradient-to-br from-tint-blue to-tint-blue-soft"
                >
                  <span className="inline-flex size-16 items-center justify-center rounded-2xl bg-panel text-brand-blue shadow-sm ring-1 ring-line">
                    <Icon className="size-8" />
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-bold text-ink">{t(`who.${key}.title`)}</h3>
                <p className="text-sm text-body">{t(`who.${key}.sub`)}</p>
                <ul className="mt-4 flex-1 space-y-2.5 text-body">
                  {(["b1", "b2", "b3"] as const).map((b) => (
                    <li key={b} className="flex items-start gap-2.5">
                      <CircleCheck
                        aria-hidden="true"
                        className="mt-0.5 size-5 shrink-0 text-brand-green"
                      />
                      {t(`who.${key}.${b}`)}
                    </li>
                  ))}
                </ul>
                <Link
                  href={signupHrefFor(type)}
                  className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-brand-blue px-4 font-semibold text-brand-blue hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                >
                  {t(`who.${key}.cta`)}
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {/* How it works */}
      <section
        id="how"
        aria-labelledby="how-title"
        className="scroll-mt-20 bg-panel py-16 sm:py-20"
      >
        <div className={container}>
          <SectionHeading id="how-title" title={t("how.title")} subtitle={t("how.subtitle")} />
          <ol className="relative mt-12 grid gap-8 md:grid-cols-4 md:gap-6">
            <span
              aria-hidden="true"
              className="absolute top-6 right-[12.5%] left-[12.5%] hidden h-0.5 bg-line md:block"
            />
            {LANDING_SECTIONS.how.map((step, index) => {
              const Icon = HOW_ICONS[step];
              return (
                <li
                  key={step}
                  className="relative flex gap-4 md:flex-col md:items-center md:text-center"
                >
                  <span className="relative inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-blue text-lg font-bold text-white ring-8 ring-panel">
                    {index + 1}
                  </span>
                  <div>
                    <span
                      aria-hidden="true"
                      className="hidden size-12 items-center justify-center rounded-xl bg-tint-blue text-brand-blue md:mx-auto md:mt-4 md:inline-flex"
                    >
                      <Icon className="size-6" />
                    </span>
                    <h3 className="font-bold text-ink md:mt-3">{t(`how.${step}.title`)}</h3>
                    <p className="mt-1 text-sm text-body">{t(`how.${step}.body`)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="mx-auto mt-10 flex w-fit items-center gap-2 rounded-full border border-line bg-tint-blue-soft px-4 py-2 text-sm text-body">
            <Bookmark aria-hidden="true" className="size-4 text-brand-blue" />
            {t("how.saveNote")}
          </p>
        </div>
      </section>

      {/* What you will need: a friendly summary only. File types and sizes are shown on the
          Documents step, where they are needed. */}
      <section
        id="need"
        aria-labelledby="need-title"
        className={cn(container, "scroll-mt-20 py-16 sm:py-20")}
      >
        <SectionHeading id="need-title" title={t("need.title")} subtitle={t("need.intro")} />
        <ul className="mt-10 grid gap-6 md:grid-cols-3">
          {LANDING_SECTIONS.who.map(({ type, key }) => {
            const Icon = TYPE_ICONS[key];
            return (
              <li key={type} className={cn(card, "border-t-4 p-6", TYPE_ACCENTS[key])}>
                <h3 className="flex items-center gap-2.5 text-lg font-bold text-ink">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-10 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                  >
                    <Icon className="size-5" />
                  </span>
                  {tTypes(type)}
                </h3>
                <p className="mt-3 leading-relaxed text-body">{t(`need.${key}`)}</p>
              </li>
            );
          })}
        </ul>
        <p className="mx-auto mt-8 flex w-fit items-center gap-2 rounded-full border border-line bg-panel px-4 py-2 text-sm text-body">
          <Camera aria-hidden="true" className="size-4 text-brand-blue" />
          {t("need.photoTip")}
        </p>
      </section>

      {/* What you get */}
      <section aria-labelledby="get-title" className="bg-panel py-16 sm:py-20">
        <div className={container}>
          <SectionHeading id="get-title" title={t("get.title")} subtitle={t("get.subtitle")} />
          <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {LANDING_SECTIONS.get
              .filter((item) => item !== "orders" || flags.medicineSales)
              .map((item) => {
                const Icon = GET_ICONS[item];
                return (
                  <li key={item} className={cn(card, "p-6")}>
                    <div className="flex items-start justify-between gap-3">
                      <span
                        aria-hidden="true"
                        className="inline-flex size-11 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                      >
                        <Icon className="size-5" />
                      </span>
                      <span className="rounded-full bg-page px-2.5 py-1 text-xs font-semibold text-body ring-1 ring-line">
                        {t("get.badge")}
                      </span>
                    </div>
                    <h3 className="mt-4 text-lg font-bold text-ink">{t(`get.${item}`)}</h3>
                    <p className="mt-1 text-sm text-body">{t(`get.${item}Body`)}</p>
                  </li>
                );
              })}
          </ul>
        </div>
      </section>

      {/* Documents stay private */}
      <section aria-labelledby="safe-title" className={cn(container, "py-16 sm:py-20")}>
        <div
          className={cn(
            card,
            "grid items-center gap-8 overflow-hidden p-6 sm:p-10 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]",
          )}
        >
          <div
            aria-hidden="true"
            className="flex h-48 items-center justify-center rounded-2xl bg-gradient-to-br from-tint-blue to-tint-blue-soft md:h-64"
          >
            <span className="relative inline-flex size-24 items-center justify-center rounded-3xl bg-brand-blue text-white shadow-lg">
              <Lock className="size-11" />
              <span className="absolute -top-3 -right-3 inline-flex size-9 items-center justify-center rounded-full bg-panel text-brand-green shadow ring-1 ring-line">
                <CircleCheck className="size-5" />
              </span>
            </span>
          </div>
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-tint-blue px-3 py-1 text-xs font-bold text-deep-blue">
              <ShieldCheck aria-hidden="true" className="size-3.5" />
              {t("safe.badge")}
            </p>
            <h2
              id="safe-title"
              className="mt-3 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl"
            >
              {t("safe.title")}
            </h2>
            <ul className="mt-5 space-y-3 text-body">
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
              className="mt-6 inline-flex min-h-11 items-center gap-1.5 font-semibold text-brand-blue underline-offset-4 hover:underline"
            >
              {t("safe.link")}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section
        id="faq"
        aria-labelledby="faq-title"
        className="scroll-mt-20 bg-panel py-16 sm:py-20"
      >
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <SectionHeading id="faq-title" title={t("faq.title")} subtitle={t("faq.subtitle")} />
          <div className="mt-10 space-y-3">
            {LANDING_SECTIONS.faq.map(({ q, a }, index) => (
              <details
                key={q}
                open={index === 0}
                className="group rounded-2xl border border-line bg-page open:bg-panel open:shadow-[var(--shadow-panel)]"
              >
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 font-semibold text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                  {t(`faq.${q}`)}
                  <span
                    aria-hidden="true"
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-tint-blue text-brand-blue transition-transform group-open:rotate-45 motion-reduce:transition-none"
                  >
                    +
                  </span>
                </summary>
                <p className="px-5 pb-5 text-body">{t(`faq.${a}`, { days })}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing call to action */}
      <section
        aria-labelledby="cta-title"
        className="bg-gradient-to-br from-deep-blue via-[#0b3bc4] to-brand-blue text-white"
      >
        <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 sm:py-20">
          <h2
            id="cta-title"
            className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl"
          >
            {t("cta.title")}
          </h2>
          <p className="mt-3 text-lg text-sky-100">{t("cta.body")}</p>
          <div className="mt-8 grid gap-3 sm:flex sm:justify-center">
            <Link href="/signup" className={primaryCta}>
              {t("cta.register")}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link href="/login" className={secondaryCta}>
              {t("cta.login")}
            </Link>
          </div>
          <p className="mt-6 inline-flex items-center gap-2 text-sm text-sky-100">
            <ShieldCheck aria-hidden="true" className="size-4" />
            {t("cta.note")}
          </p>
        </div>
      </section>
    </>
  );
}

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  getFlags,
  docTypesFor,
  PARTNER_DOC_TYPES,
  requiredDocTypes,
  type PartnerType,
} from "@acurexpress/core";
import { company } from "@/config/company";
import { LANDING_SECTIONS, signupHrefFor } from "@/config/landing";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { siteUrl } from "@/lib/site-url";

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

/** Partner landing (static; docs/specs/partner-t5-screens.md §10). Reads no session and no database. */
export default async function LandingPage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("landing");
  const tDocs = await getTranslations("documents.types");
  const tTypes = await getTranslations("partnerTypes");
  const flags = getFlags();
  return (
    <div className="mx-auto max-w-7xl px-4">
      <section className="grid items-center gap-8 py-10 md:grid-cols-2 md:py-16">
        <div>
          <h1 className="text-3xl leading-tight font-extrabold text-ink md:text-4xl">
            {t("hero.title")}
          </h1>
          <p className="mt-3 max-w-xl text-body">{t("hero.body")}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/signup"
              className="inline-flex min-h-11 items-center rounded-md bg-brand-blue px-5 font-semibold text-white hover:bg-deep-blue"
            >
              {t("hero.getStarted")}
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center rounded-md border border-brand-blue px-5 font-semibold text-brand-blue hover:bg-tint-blue"
            >
              {t("hero.login")}
            </Link>
          </div>
        </div>
        <div aria-hidden="true" className="panel mx-auto w-full max-w-sm p-5">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">
            {t("hero.mockTitle")}
          </p>
          <div className="mt-3 flex items-center gap-3">
            <div className="size-12 rounded-lg bg-tint-blue" />
            <div>
              <p className="font-bold text-ink">{t("hero.mockName")}</p>
              <p className="text-sm text-body">{t("hero.mockLine")}</p>
            </div>
          </div>
          <p className="mt-4 text-xs text-muted">{t("hero.mockNote")}</p>
        </div>
      </section>

      <section aria-labelledby="who" className="py-8">
        <h2 id="who" className="text-2xl font-bold text-ink">
          {t("who.title")}
        </h2>
        <ul className="mt-4 grid gap-4 md:grid-cols-3">
          {LANDING_SECTIONS.who.map(({ type, key }) => (
            <li key={key} className="panel flex flex-col p-5">
              <h3 className="text-lg font-bold text-ink">{t(`who.${key}.title`)}</h3>
              <ul className="mt-2 flex-1 list-disc space-y-1 pl-5 text-body">
                <li>{t(`who.${key}.b1`)}</li>
                <li>{t(`who.${key}.b2`)}</li>
                <li>{t(`who.${key}.b3`)}</li>
              </ul>
              <Link
                href={signupHrefFor(type)}
                className="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-blue underline-offset-4 hover:underline"
              >
                {t(`who.${key}.cta`)}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how" className="py-8">
        <h2 id="how" className="text-2xl font-bold text-ink">
          {t("how.title")}
        </h2>
        <ol className="mt-4 grid gap-4 md:grid-cols-4">
          {LANDING_SECTIONS.how.map((step, index) => (
            <li key={step} className="panel p-5">
              <p className="text-sm font-bold text-brand-blue">{index + 1}</p>
              <h3 className="mt-1 font-bold text-ink">{t(`how.${step}.title`)}</h3>
              <p className="mt-1 text-sm text-body">{t(`how.${step}.body`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="need" className="py-8">
        <h2 id="need" className="text-2xl font-bold text-ink">
          {t("need.title")}
        </h2>
        <p className="mt-2 text-body">{t("need.intro")}</p>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {LANDING_SECTIONS.who.map(({ type }) => (
            <NeedList
              key={type}
              type={type}
              title={tTypes(type)}
              label={(key) => tDocs(key)}
              optional={t("need.optional")}
              whenNotOwner={t("need.whenNotOwner")}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="get" className="py-8">
        <h2 id="get" className="text-2xl font-bold text-ink">
          {t("get.title")}
        </h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-4">
          {LANDING_SECTIONS.get
            .filter((item) => item !== "orders" || flags.medicineSales)
            .map((item) => (
              <li key={item} className="panel p-4 font-semibold text-ink">
                {t(`get.${item}`)}
              </li>
            ))}
        </ul>
      </section>

      <section id="faq" aria-labelledby="faq-title" className="py-8">
        <h2 id="faq-title" className="text-2xl font-bold text-ink">
          {t("faq.title")}
        </h2>
        <div className="mt-4 divide-y divide-line rounded-lg border border-line bg-panel">
          {LANDING_SECTIONS.faq.map(({ q, a }) => (
            <details key={q} className="group p-4">
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">
                {t(`faq.${q}`)}
              </summary>
              <p className="mt-2 text-body">{t(`faq.${a}`, { days: company.reviewWorkingDays })}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

function NeedList({
  type,
  title,
  label,
  optional,
  whenNotOwner,
}: {
  type: PartnerType;
  title: string;
  label: (key: keyof typeof PARTNER_DOC_TYPES) => string;
  optional: string;
  whenNotOwner: string;
}) {
  const required = new Set(requiredDocTypes(type, false));
  return (
    <div className="panel p-5">
      <h3 className="font-bold text-ink">{title}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-body">
        {docTypesFor(type).map((key) => (
          <li key={key}>
            {label(key)}
            {PARTNER_DOC_TYPES[key].required === "when_not_owner"
              ? ` (${whenNotOwner})`
              : !required.has(key)
                ? ` (${optional})`
                : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

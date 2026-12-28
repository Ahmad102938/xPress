import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";

const SLUGS = ["terms", "privacy", "partnerAgreement"] as const;

export function generateStaticParams() {
  return SLUGS.map((slug) => ({ slug }));
}

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** TODO_HCQ: legal texts are placeholders until HCQ Care publishes them. */
export default async function LegalPage({ params }: PageProps<"/[locale]/legal/[slug]">) {
  const { slug, locale } = await params;
  setRequestLocale(locale as Locale);
  if (!(SLUGS as readonly string[]).includes(slug)) notFound();
  const tFooter = await getTranslations("footer");
  const t = await getTranslations("legal");
  return (
    <div className="mx-auto max-w-2xl px-4 py-9 md:py-16">
      <div className="panel p-4 md:p-6">
        <h1 className="text-2xl font-extrabold text-ink">
          {tFooter(slug as (typeof SLUGS)[number])}
        </h1>
        <p className="mt-2 text-body">{t("title")}</p>
        <p className="mt-2 text-body">{t("body")}</p>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

/**
 * Where the gate sends a signed-in user when their partner state can't be read (database or
 * network trouble). Not indexed. "Try again" re-runs the gate through /auth/continue.
 */
export async function generateMetadata({
  params,
}: PageProps<"/[locale]/error">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "unavailable" });
  return { title: t("metaTitle") };
}

export default async function UnavailablePage({ params }: PageProps<"/[locale]/error">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("unavailable");
  const retry = `/auth/continue?next=${encodeURIComponent(locale === "hi" ? "/hi" : "/")}`;
  return (
    <div className="mx-auto max-w-xl px-4 py-9 md:py-16">
      <div className="panel p-4 md:p-6">
        <h1 className="text-2xl font-extrabold text-ink">{t("title")}</h1>
        <p className="mt-2 text-body">{t("body")}</p>
        <div className="mt-4 flex flex-wrap gap-3 md:mt-6">
          <a
            href={retry}
            className="inline-flex min-h-11 items-center rounded-md bg-brand-blue px-4 font-semibold text-white hover:bg-deep-blue"
          >
            {t("retry")}
          </a>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center px-2 font-semibold text-brand-blue underline"
          >
            {t("home")}
          </Link>
        </div>
      </div>
    </div>
  );
}

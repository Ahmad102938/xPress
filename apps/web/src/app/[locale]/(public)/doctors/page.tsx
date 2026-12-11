import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DirectoryListPage } from "@/features/directory/components/list-page";
import type { Locale } from "@/i18n/routing";

/** L1 directory list (docs/specs/listing-l1-public-directory.md §6.1). Lists are noindex (L-11). */
export async function generateMetadata({
  params,
}: PageProps<"/[locale]/doctors">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "directory.doctors" });
  return { title: t("title"), description: t("intro"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[locale]/doctors">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return <DirectoryListPage type="independent_doctor" searchParams={searchParams} />;
}

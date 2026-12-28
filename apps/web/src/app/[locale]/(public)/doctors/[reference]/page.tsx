import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DirectoryDetailsPage } from "@/features/directory/components/details-page";
import { entryFor } from "@/features/directory/server";
import type { Locale } from "@/i18n/routing";

/** L1 directory details (docs/specs/listing-l1-public-directory.md §6.1): indexable when listed (L-11). */
export async function generateMetadata({
  params,
}: PageProps<"/[locale]/doctors/[reference]">): Promise<Metadata> {
  const { locale, reference } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "directory" });
  const entry = await entryFor("independent_doctor", reference);
  if (!entry || entry === "missing")
    return { title: t("notAvailableTitle"), robots: { index: false } };
  return { title: entry.name, alternates: { canonical: `/doctors/${entry.reference}` } };
}

export default async function Page({ params }: PageProps<"/[locale]/doctors/[reference]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return <DirectoryDetailsPage type="independent_doctor" params={params} />;
}

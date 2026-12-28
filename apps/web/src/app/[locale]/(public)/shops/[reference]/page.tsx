import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFlags } from "@acurexpress/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DirectoryDetailsPage } from "@/features/directory/components/details-page";
import { entryFor } from "@/features/directory/server";
import type { Locale } from "@/i18n/routing";

/** L1 directory details (docs/specs/listing-l1-public-directory.md §6.1): indexable when listed (L-11). */
export async function generateMetadata({
  params,
}: PageProps<"/[locale]/shops/[reference]">): Promise<Metadata> {
  const { locale, reference } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "directory" });
  const entry = await entryFor("shop", reference);
  if (!entry || entry === "missing")
    return { title: t("notAvailableTitle"), robots: { index: false } };
  return { title: entry.name, alternates: { canonical: `/shops/${entry.reference}` } };
}

export default async function Page({ params }: PageProps<"/[locale]/shops/[reference]">) {
  if (!getFlags().shopNetwork) notFound();
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return <DirectoryDetailsPage type="shop" params={params} />;
}

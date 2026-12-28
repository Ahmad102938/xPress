import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ClinicDetailsPage } from "@/features/directory/clinic/clinic-page";
import { entryFor } from "@/features/directory/server";
import type { Locale } from "@/i18n/routing";

/** L1 directory details (docs/specs/listing-l1-public-directory.md §6.1): indexable when listed (L-11). */
export async function generateMetadata({
  params,
}: PageProps<"/[locale]/clinics/[reference]">): Promise<Metadata> {
  const { locale, reference } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "directory" });
  const entry = await entryFor("clinic", reference);
  if (!entry || entry === "missing")
    return { title: t("notAvailableTitle"), robots: { index: false } };
  return { title: entry.name, alternates: { canonical: `/clinics/${entry.reference}` } };
}

export default async function Page({ params }: PageProps<"/[locale]/clinics/[reference]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return <ClinicDetailsPage params={params} />;
}

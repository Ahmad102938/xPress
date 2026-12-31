import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DOCTOR_REFERENCE } from "@acurexpress/db/directory";
import { DoctorDetailsPage, DoctorNotFound } from "@/features/directory/doctor/doctor-page";
import { doctorCity } from "@/features/directory/doctor/model";
import { entryFor } from "@/features/directory/server";
import type { Locale } from "@/i18n/routing";
import { siteUrl } from "@/lib/site-url";

/** The public doctor page (DP2): indexable while listed (L-11), one canonical address per language. */
export async function generateMetadata({
  params,
}: PageProps<"/[locale]/doctors/[reference]">): Promise<Metadata> {
  const { locale, reference } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "directory.doctor" });
  const entry = await entryFor("independent_doctor", reference);
  if (!entry || entry === "missing" || entry.type !== "doctor")
    return { title: t("unavailableTitle"), robots: { index: false } };
  const { name, speciality } = entry;
  const city = doctorCity(entry);
  const title = !speciality
    ? name
    : city
      ? t("metaTitle", { name, speciality, city })
      : t("metaTitleNoCity", { name, speciality });
  const path = `/doctors/${entry.reference}`;
  return {
    metadataBase: new URL(siteUrl()),
    title,
    description: t("metaDescription", { who: title }),
    alternates: {
      canonical: locale === "hi" ? `/hi${path}` : path,
      languages: { en: path, hi: `/hi${path}` },
    },
  };
}

export default async function Page({ params }: PageProps<"/[locale]/doctors/[reference]">) {
  const { locale, reference } = await params;
  setRequestLocale(locale as Locale);
  // Not notFound(): a not-found file here is rendered before the locale is set, which turns the whole page English. The
  // response has already started streaming by then, so the status would be 200 either way; both are noindex.
  if (!DOCTOR_REFERENCE.test(reference)) return <DoctorNotFound />;
  return <DoctorDetailsPage params={params} />;
}

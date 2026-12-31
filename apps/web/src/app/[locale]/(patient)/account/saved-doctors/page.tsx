import type { Metadata } from "next";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { createClient } from "@acurexpress/db/server";
import { requirePatient } from "@/features/auth/server/require-patient";
import { loadSavedDoctors } from "@/features/saved-doctors/data";
import { SavedDoctorList } from "@/features/saved-doctors/saved-list";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { PrivatePage } from "../../page-header";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/account/saved-doctors">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "account.saved" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** DP4 (docs/specs/doctor-dp4-saved-and-reviews.md §5): the account's saved doctors, read with its own session. */
async function SavedDoctors({ locale }: { locale: Locale }) {
  await requirePatient("/account/saved-doctors");
  const items = await loadSavedDoctors(await createClient());
  if (items) return <SavedDoctorList items={items} />;
  const t = await getTranslations({ locale, namespace: "account.saved" });
  return (
    <div className="panel grid justify-items-start gap-3 border border-line p-4">
      <p role="alert" className="text-body">
        {t("loadError")}
      </p>
      <a
        href=""
        className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
      >
        {t("retry")}
      </a>
    </div>
  );
}

export default async function SavedDoctorsPage({
  params,
}: PageProps<"/[locale]/account/saved-doctors">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("account.saved");
  return (
    <PrivatePage title={t("title")} intro={t("intro")}>
      <div className="grid gap-3">
        <Link
          href="/account"
          className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t("back")}
        </Link>
        <Suspense fallback={<div className="panel min-h-48 border border-line" aria-busy="true" />}>
          <SavedDoctors locale={locale as Locale} />
        </Suspense>
      </div>
    </PrivatePage>
  );
}

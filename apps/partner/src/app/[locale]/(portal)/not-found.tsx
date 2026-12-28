import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";

/**
 * Not-found for an unknown, foreign or (in production) sample workspace id. The same page and the
 * same words for all three (no enumeration, spec §6.2).
 */
export default async function PortalNotFound() {
  const t = await getTranslations("portal.notFound");
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-9 md:py-16">
      <div className="panel">
        <EmptyState
          illustration="folder"
          title={t("title")}
          body={t("body")}
          action={
            <Link
              href="/dashboard"
              className="inline-flex min-h-11 items-center rounded-xl bg-brand-blue px-5 font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              {t("back")}
            </Link>
          }
        />
      </div>
    </main>
  );
}

import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";

/**
 * In-shell not-found. The same page for an unknown path, an unknown workspace id and a workspace
 * that is not the caller's (no enumeration, spec §6.2).
 */
export default async function WorkspaceNotFound() {
  const t = await getTranslations("portal.notFound");
  return (
    <div className="panel mx-auto mt-3 max-w-2xl md:mt-4">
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
  );
}

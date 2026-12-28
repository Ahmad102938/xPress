import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { workspaceHref, type NavKey } from "@/portal/nav";
import { IdentityHeader } from "./identity-header";
import { currentUser } from "./portal-shell";
import type { Workspace } from "@/portal/types";
import { EmptyState, type Illustration } from "./ui/empty-state";
import { PageHeader } from "./ui/page-header";

/** A module page with its header and the "available soon" empty state (production, or not built yet). */
export async function ModulePlaceholder({
  navKey,
  illustration,
}: {
  ws: Workspace;
  navKey: NavKey | "notifications";
  illustration: Illustration;
}) {
  const t = await getTranslations("portal");
  return (
    <>
      <PageHeader title={t(`nav.${navKey}`)} />
      <div className="panel mt-4 md:mt-6">
        <EmptyState illustration={illustration} title={t("empty.title")} body={t("empty.body")} />
      </div>
    </>
  );
}

/** A dashboard before its modules are built: identity header + empty state (samples) or an appointments link (real). */
export async function DashboardPlaceholder({
  ws,
  illustration,
  before,
}: {
  ws: Workspace;
  illustration: Illustration;
  /** C1: real content shown above the empty state (the directory status card). */
  before?: React.ReactNode;
}) {
  const [t, user] = await Promise.all([getTranslations("portal"), currentUser()]);
  return (
    <>
      <IdentityHeader ws={ws} userName={user.name || null} />
      {before && <div className="mt-4 md:mt-6">{before}</div>}
      {ws.sample ? (
        <div className="panel mt-4 md:mt-6">
          <EmptyState illustration={illustration} title={t("empty.title")} body={t("empty.body")} />
        </div>
      ) : (
        // BP0a B3 (OD-6): a real account sees no placeholder panel, only a way to its appointments.
        ws.type !== "shop" && (
          <Link
            href={workspaceHref(
              ws.id,
              ws.type === "clinic" ? "clinic/appointments" : "doctor/consultations",
            )}
            className="mt-4 inline-flex min-h-11 items-center gap-2 font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none md:mt-6"
          >
            {t("dashboardSeeAppointments")}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        )
      )}
    </>
  );
}

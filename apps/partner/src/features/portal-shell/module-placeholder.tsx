import { getTranslations } from "next-intl/server";
import type { NavKey } from "@/portal/nav";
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
      <div className="panel mt-6">
        <EmptyState illustration={illustration} title={t("empty.title")} body={t("empty.body")} />
      </div>
    </>
  );
}

/** A dashboard before its modules are built (or in production): identity header + empty state. */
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
      {before && <div className="mt-6">{before}</div>}
      <div className="panel mt-6">
        <EmptyState illustration={illustration} title={t("empty.title")} body={t("empty.body")} />
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { GateUnavailableError, gateInput, requirePartnerState } from "@/features/gate/gate";
import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { myShopWorkspaces } from "@/portal/data/supabase-shop";
import { workspaceHref } from "@/portal/nav";
import { resolveLanding } from "@/portal/resolve";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/dashboard">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "dashboard" });
  return { title: t("metaTitle") };
}

/**
 * The single post-login landing (docs/specs/partner-portal-seed1.md §5): resolves the user's
 * destination and redirects. It renders nothing of its own.
 */
export default async function DashboardPage({ params }: PageProps<"/[locale]/dashboard">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <Suspense>
      <Resolve />
    </Suspense>
  );
}

async function Resolve(): Promise<null> {
  const gate = await requirePartnerState("dashboard", "/dashboard");
  const app = gate.state.application;
  // P1 (§14.2): shop workspaces are shop records (suspended ones skipped).
  const shops =
    gate.state.has_partner_role === true
      ? (await myShopWorkspaces()).filter((row) => row.effective_state !== "suspended")
      : [];
  const destination = resolveLanding({
    shopWorkspaces: shops.map((row) => ({
      id: row.workspace_id,
      applicationId: row.application_id,
      name: row.display_name,
      reference: row.reference,
    })),
    gate: gateInput(gate),
    memberships: gate.team.memberships,
    invitations: gate.team.invitations.length,
    application: app
      ? { id: app.id, partnerType: app.partner_type, status: app.status, withdrawn: app.withdrawn }
      : null,
  });
  const locale = await getLocale();
  switch (destination.kind) {
    case "redirect":
      return redirect({ href: destination.href, locale });
    case "workspace":
      return redirect({ href: workspaceHref(destination.id, destination.type), locale });
    case "chooser":
      return redirect({ href: "/workspaces", locale });
    case "unavailable":
      throw new GateUnavailableError();
  }
}

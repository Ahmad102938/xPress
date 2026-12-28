import { cookies } from "next/headers";
import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { firstName } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { company } from "@/config/company";
import { partnerGate } from "@/features/gate/gate";
import { Link } from "@/i18n/navigation";
import { getPartnerData } from "@/portal/data";
import { isSampleEnv } from "@/portal/env";
import { listWorkspaces } from "@/portal/guard";
import type { Workspace } from "@/portal/types";
import { BottomNav } from "./bottom-nav";
import { NotConnectedProvider } from "./not-connected";
import { Sidebar } from "./sidebar";
import { parseSidebarPref, SIDEBAR_COOKIE } from "./sidebar-pref";
import { SidebarRoot } from "./sidebar-state";
import { TopBar } from "./top-bar";
import { initialsOf, type ShellWorkspace } from "./types";
import { loadWorkspaceLogoUrl } from "@/features/shop/logo";
import { SampleDataStrip } from "./ui/sample-strip";

/**
 * The signed-in portal shell (brief §7): sidebar / rail / bottom nav from the nav config, top bar,
 * sample strip, toast region, footer. Server component; the workspace was authorised by the caller.
 */
export async function toShellWorkspace(ws: Workspace): Promise<ShellWorkspace> {
  const t = await getTranslations("portal.identity");
  // S-UI1c D-4: who may read the logo (shop owner; clinic owner or clinic admin); samples keep initials.
  const readsLogo =
    !ws.sample &&
    ((ws.type === "shop" && ws.role === "owner") ||
      (ws.type === "clinic" && (ws.role === "owner" || ws.role === "clinic_admin")));
  const logoUrl = readsLogo
    ? await loadWorkspaceLogoUrl(ws.type === "shop" ? "shop" : "clinic", ws.id)
    : null;
  return {
    id: ws.id,
    type: ws.type,
    doctorMode: ws.doctorMode,
    consultMode: ws.consultMode,
    name: ws.businessName ?? t("fallbackName"),
    reference: ws.reference,
    restricted: ws.state === "restricted",
    sample: ws.sample,
    frontDesk: ws.role === "clinic_staff",
    logoUrl,
  };
}

/** The signed-in user's own name (profiles.full_name, own row). Cached per request. */
export const currentUser = cache(
  async (): Promise<{ name: string; initials: string; first: string | null }> => {
    const gate = await partnerGate();
    if (gate.kind !== "signed_in") return { name: "", initials: "", first: null };
    const supabase = await createClient();
    const { data } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", gate.user.id)
      .maybeSingle();
    const name = data?.full_name?.trim() ?? "";
    return { name, initials: initialsOf(name), first: name ? firstName(name) : null };
  },
);

export async function PortalShell({ ws, children }: { ws: Workspace; children: React.ReactNode }) {
  const [data, lists, user, tFooter, tShell, jar] = await Promise.all([
    getPartnerData(),
    listWorkspaces(),
    currentUser(),
    getTranslations("footer"),
    getTranslations("portal.shell"),
    cookies(),
  ]);
  const sidebarPref = parseSidebarPref(jar.get(SIDEBAR_COOKIE)?.value);
  // Independent reads, together (each is cached per request).
  const [summary, current, real, samples] = await Promise.all([
    data.getShellSummary(ws),
    toShellWorkspace(ws),
    Promise.all(lists.real.map(toShellWorkspace)),
    Promise.all(lists.samples.map(toShellWorkspace)),
  ]);
  // C1: only sample workspaces show sample data, so only they carry the strip.
  const sampleMode = isSampleEnv() && ws.sample;
  return (
    <NotConnectedProvider>
      <SidebarRoot initial={sidebarPref}>
        <Sidebar ws={current} real={real} samples={samples} counts={summary.counts} />
        <div className="sb-open:md:pl-[248px] flex min-h-dvh flex-col md:pl-[72px]">
          <TopBar ws={current} unread={summary.unreadNotifications} user={user} />
          {sampleMode && <SampleDataStrip />}
          <main
            id="main"
            tabIndex={-1}
            className="flex-1 px-4 pt-3 pb-24 text-sm outline-none md:px-6 md:pt-6 md:pb-8 xl:px-8 xl:pt-8"
          >
            {/* UI-R1: left-aligned content, max 1280px (no centred column). */}
            <div className="w-full max-w-[1280px] min-w-0">{children}</div>
          </main>
          <footer className="mb-16 border-t border-line px-4 py-4 text-[13px] text-body md:mb-0 md:px-6 xl:px-8">
            <div className="flex max-w-[1280px] flex-col items-center gap-2 md:flex-row md:justify-between">
              {/* UI-R1: the "not an emergency service" notice lives here on every page (and in full on Help). */}
              <p className="text-center md:text-left">
                {tFooter("copyright", { company: company.legalName })}
                <span aria-hidden="true"> · </span>
                {tShell("notEmergency")}
              </p>
              <nav aria-label={tFooter("legal")}>
                <ul className="flex flex-wrap justify-center gap-x-5">
                  {(["terms", "privacy", "partnerAgreement"] as const).map((slug) => (
                    <li key={slug}>
                      <Link
                        href={`/legal/${slug}`}
                        className="inline-flex min-h-11 items-center underline-offset-4 hover:text-ink hover:underline"
                      >
                        {tFooter(slug)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </footer>
        </div>
      </SidebarRoot>
      <BottomNav ws={current} counts={summary.counts} company={company.legalName} />
    </NotConnectedProvider>
  );
}

/** Shell placeholder while the guard runs (same frame, no layout shift). */
export function PortalShellSkeleton() {
  return (
    <div aria-busy="true" className="min-h-dvh md:pl-[72px] xl:pl-[248px]">
      <div className="fixed inset-y-0 left-0 hidden w-[72px] bg-sidebar md:block xl:w-[248px]" />
      <div className="h-14 border-b border-line bg-panel" />
      <div className="max-w-[1280px] space-y-3 px-4 pt-3 md:space-y-4 md:px-6 md:pt-6 xl:px-8 xl:pt-8">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-line motion-reduce:animate-none" />
        <div className="h-40 animate-pulse rounded-2xl bg-panel motion-reduce:animate-none" />
      </div>
    </div>
  );
}

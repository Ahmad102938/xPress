import { ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { AlertBell } from "@/features/alerts/components/alert-bell";
import { alertCounts } from "@/features/alerts/data";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import type { ActiveStaff } from "@/features/gate/state";
import { IdleGuard } from "@/features/session/idle-guard";
import { isProductionEnv } from "@/lib/site-url";
import { BrandMark } from "./brand-mark";
import { MobileChrome } from "./mobile-chrome";
import { SideNav } from "./side-nav";
import { StaffAvatar } from "./staff-avatar";
import { StagingTag } from "./staging-tag";

/** The role shown under the name: Super Admin first when held, otherwise the first role. */
function primaryRole(staff: ActiveStaff): string | null {
  return (staff.roles.find((role) => role.key === "super_admin") ?? staff.roles[0])?.label ?? null;
}

/**
 * The signed-in frame (§9.6). Desktop (lg+): a fixed deep-blue sidebar with the grouped,
 * permission-driven navigation and the account card, and a slim top bar. Below lg: MobileChrome
 * (top bar, drawer, bottom tabs). The page renders in <main id="main">.
 */
export async function StaffShell({
  staff,
  children,
}: {
  staff: ActiveStaff;
  children: React.ReactNode;
}) {
  const t = await getTranslations("header");
  const staging = !isProductionEnv();
  const role = primaryRole(staff);
  // P2 (§5.1): the alerts bell for staff who can decide shop requests.
  const reviewer = staff.permissions.includes("partner.shop.decide");
  const counts = reviewer ? await alertCounts() : null;
  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-deep-blue text-white lg:flex">
        <div className="flex items-center gap-3 px-4 pt-3.5 pb-4 md:px-5 md:pt-5 md:pb-6">
          <BrandMark />
          <div className="leading-tight">
            <p className="font-bold">A-CureXpress</p>
            <p className="text-[11px] font-semibold tracking-[0.14em] text-sky-200 uppercase">
              {t("console")}
            </p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-3 md:pb-4">
          <SideNav permissions={staff.permissions} />
        </div>
        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-3 rounded-xl bg-white/10 p-2.5">
            <StaffAvatar name={staff.displayName} className="bg-white text-deep-blue" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{staff.displayName}</p>
              {role && <p className="truncate text-xs text-sky-100">{role}</p>}
            </div>
          </div>
          <SignOutButton variant="sidebar" className="mt-2" />
        </div>
      </aside>

      <header className="sticky top-0 z-20 hidden h-16 items-center justify-between gap-4 border-b border-line bg-panel/90 px-4 backdrop-blur md:px-8 lg:flex">
        <p className="inline-flex items-center gap-2 text-sm text-body">
          <ShieldCheck aria-hidden="true" className="size-4 text-brand-blue" />
          {t("activityLogged")}
        </p>
        <div className="flex items-center gap-4">
          {staging && <StagingTag />}
          {reviewer && <AlertBell fresh={counts?.fresh ?? null} />}
          <div className="flex items-center gap-3">
            <StaffAvatar name={staff.displayName} className="size-9" />
            <div className="leading-tight">
              <p className="text-sm font-semibold text-ink">
                <span className="sr-only">{t("signedInAs", { name: "" })}</span>
                {staff.displayName}
              </p>
              {role && <p className="text-xs text-body">{role}</p>}
            </div>
          </div>
        </div>
      </header>

      <MobileChrome
        displayName={staff.displayName}
        roleLabel={role}
        permissions={staff.permissions}
        staging={staging}
        bell={reviewer ? <AlertBell fresh={counts?.fresh ?? null} /> : undefined}
      />

      <main
        id="main"
        className="mx-auto w-full max-w-7xl px-4 pt-4 pb-28 sm:px-6 md:pt-6 lg:px-8 lg:pt-8 lg:pb-12"
      >
        {children}
      </main>
      <IdleGuard timeoutMinutes={staff.idleTimeoutMinutes} />
    </div>
  );
}

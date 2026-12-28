import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { card } from "@/lib/ui";
import { requireStaff } from "@/features/gate/require-staff";
import { InvitationList } from "@/features/staff/components/invitation-list";
import { InviteForm } from "@/features/staff/components/invite-form";
import { listInvitations, roleCatalog, roleChips } from "@/features/staff/data";
import { formatDateTime } from "@/lib/age";
import { siteUrl } from "@/lib/site-url";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invite");
  return { title: t("metaTitle") };
}

/** Invite staff (staff.manage). No invitation email is sent in A1: pass the sign-in URL on. */
export default async function InvitePage() {
  const staff = await requireStaff("staff.manage");
  const t = await getTranslations("invite");
  const [catalog, invitations] = await Promise.all([roleCatalog(), listInvitations()]);
  const isSuperAdmin = staff.roles.some((role) => role.key === "super_admin");
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mt-4 grid items-start gap-3.5 md:mt-6 md:gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className={cn(card, "p-4 sm:p-6")}>
          <InviteForm
            roles={catalog.roles}
            canGrantPowerful={isSuperAdmin}
            signInUrl={`${siteUrl()}/login`}
          />
        </div>
        <section aria-labelledby="open-title" className={cn(card, "p-4 sm:p-6")}>
          <h2 id="open-title" className="text-lg font-bold">
            {t("openTitle")}
          </h2>
          <div>
            <InvitationList
              canManage
              invitations={invitations.map((inv) => ({
                id: inv.id,
                email: inv.email,
                roles: roleChips(inv.roles)
                  .map((r) => r.label)
                  .join(", "),
                expires: formatDateTime(inv.expires_at),
              }))}
            />
          </div>
        </section>
      </div>
    </StaffShell>
  );
}

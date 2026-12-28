import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { StaffShell } from "@/components/staff-shell";
import { StaffAvatar } from "@/components/staff-avatar";
import { StatusLabel } from "@/components/status-label";
import { cn } from "@acurexpress/ui";
import { ArrowLeft, History, ShieldCheck, UserCog } from "lucide-react";
import { card, textLink } from "@/lib/ui";
import { requireStaff } from "@/features/gate/require-staff";
import {
  GrantRole,
  RevokeRoleButton,
  StatusAction,
  type Blocked,
} from "@/features/staff/components/staff-actions";
import { getStaff, roleCatalog } from "@/features/staff/data";
import { formatDateTime } from "@/lib/age";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staffDetail");
  return { title: t("metaTitle") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Assignment = {
  id: string;
  role_key: string;
  label: string;
  granted_at: string;
  revoked_at: string | null;
};
type Event = { id: string; created_at: string; action: string; metadata: Record<string, unknown> };

/** One staff member (staff.read; actions need staff.manage). Guard rails mirror the database. */
export default async function StaffDetailPage({ params }: PageProps<"/staff/[id]">) {
  const staff = await requireStaff("staff.read");
  const t = await getTranslations("staffDetail");
  const { id } = await params;
  const person = UUID.test(id) ? await getStaff(id) : null;
  if (!person) {
    return (
      <StaffShell staff={staff}>
        <div className={cn(card, "p-5 text-center md:p-8")}>
          <p className="text-body">{t("notFound")}</p>
          <Link href="/staff" className={cn(textLink, "mt-3")}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            {t("back")}
          </Link>
        </div>
      </StaffShell>
    );
  }

  const canManage = staff.permissions.includes("staff.manage");
  const isSuperAdmin = staff.roles.some((role) => role.key === "super_admin");
  const catalog = canManage ? await roleCatalog() : null;
  const powerful = new Set(
    catalog?.roles.filter((r) => r.is_powerful).map((r) => r.key) ?? ["super_admin"],
  );
  const assignments = (Array.isArray(person.assignments)
    ? person.assignments
    : []) as unknown as Assignment[];
  const active = assignments.filter((a) => !a.revoked_at);
  const past = assignments.filter((a) => a.revoked_at);
  const events = (Array.isArray(person.recent_events)
    ? person.recent_events
    : []) as unknown as Event[];
  const reasonMin = staff.reasonMinChars;

  const blockedFor = (roleKey?: string): Blocked => {
    if (person.is_self) return "self";
    if (roleKey === "super_admin" && person.is_last_super_admin) return "lastSuperAdmin";
    if ((roleKey ? powerful.has(roleKey) : person.holds_powerful_role) && !isSuperAdmin)
      return "superOnly";
    return null;
  };
  const statusBlocked: Blocked = person.is_self
    ? "self"
    : person.is_last_super_admin && person.status === "active"
      ? "lastSuperAdmin"
      : person.holds_powerful_role && !isSuperAdmin
        ? "superOnly"
        : null;

  return (
    <StaffShell staff={staff}>
      <Link href="/staff" className={cn(textLink, "-ml-1 px-1")}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>
      <div className={cn(card, "mt-2 flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-6")}>
        <StaffAvatar name={person.display_name} className="size-16 text-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-bold tracking-tight">{person.display_name}</h1>
            <StatusLabel status={person.status} />
          </div>
          <p className="truncate text-body">{person.login_email}</p>
        </div>
      </div>
      {person.is_self && (
        <p className="mt-3 rounded-xl border border-line bg-tint-blue-soft p-3 text-sm text-ink md:mt-4">
          {t("selfNote")}
        </p>
      )}
      <div className="mt-4 grid gap-3.5 md:mt-6 md:gap-6 lg:grid-cols-2">
        <section className={cn(card, "p-4 sm:p-6")} aria-labelledby="roles-title">
          <h2 id="roles-title" className="inline-flex items-center gap-2 text-lg font-bold">
            <ShieldCheck aria-hidden="true" className="size-5 text-brand-blue" />
            {t("rolesTitle")}
          </h2>
          <ul className="mt-3 divide-y divide-line">
            {active.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div>
                  <p className="font-semibold">{a.label}</p>
                  <p className="text-sm text-muted">
                    {t("granted", { date: formatDateTime(a.granted_at) })}
                  </p>
                </div>
                {canManage && (
                  <RevokeRoleButton
                    userId={person.user_id}
                    name={person.display_name}
                    role={{
                      key: a.role_key,
                      label: a.label,
                      is_powerful: powerful.has(a.role_key),
                    }}
                    reasonMinChars={reasonMin}
                    blocked={blockedFor(a.role_key)}
                  />
                )}
              </li>
            ))}
          </ul>
          {canManage && catalog && !person.is_self && (
            <GrantRole
              userId={person.user_id}
              name={person.display_name}
              canGrantPowerful={isSuperAdmin}
              roles={catalog.roles.filter((r) => !active.some((a) => a.role_key === r.key))}
            />
          )}
          {past.length > 0 && (
            <>
              <h3 className="mt-3 text-sm font-bold md:mt-4">{t("pastRoles")}</h3>
              <ul className="mt-1 text-sm text-body">
                {past.map((a) => (
                  <li key={a.id}>
                    {a.label}: {t("revoked", { date: formatDateTime(a.revoked_at) })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className={cn(card, "p-4 sm:p-6")} aria-labelledby="status-title">
          <h2 id="status-title" className="inline-flex items-center gap-2 text-lg font-bold">
            <UserCog aria-hidden="true" className="size-5 text-brand-blue" />
            {t("statusTitle")}
          </h2>
          {person.deactivated_at && person.status === "deactivated" && (
            <p className="mt-1 text-sm text-body">
              {t("deactivatedOn", { date: formatDateTime(person.deactivated_at) })}
            </p>
          )}
          {canManage && (
            <div className="mt-3">
              <StatusAction
                key={person.status}
                userId={person.user_id}
                name={person.display_name}
                status={person.status}
                reasonMinChars={reasonMin}
                blocked={statusBlocked}
              />
            </div>
          )}
        </section>
      </div>

      <section className="mt-5 md:mt-8" aria-labelledby="events-title">
        <h2 id="events-title" className="inline-flex items-center gap-2 text-lg font-bold">
          <History aria-hidden="true" className="size-5 text-brand-blue" />
          {t("eventsTitle")}
        </h2>
        {events.length === 0 ? (
          <p className="mt-2 text-body">{t("eventsEmpty")}</p>
        ) : (
          <ul className={cn(card, "mt-3 divide-y divide-line text-sm")}>
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
                <span className="font-mono">
                  {e.action}
                  {typeof e.metadata?.role === "string" ? ` (${e.metadata.role})` : ""}
                </span>
                <span className="text-body">{formatDateTime(e.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </StaffShell>
  );
}

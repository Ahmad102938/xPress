import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Search, UserPlus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { RoleChips } from "@/components/role-chips";
import { StaffAvatar } from "@/components/staff-avatar";
import { StaffShell } from "@/components/staff-shell";
import { StatusLabel } from "@/components/status-label";
import { requireStaff } from "@/features/gate/require-staff";
import { listStaff, roleChips } from "@/features/staff/data";
import { formatDateTime } from "@/lib/age";
import { card, field, fieldLabel, primaryButton, secondaryButton, tableHead } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staff");
  return { title: t("metaTitle") };
}

/** Staff list (staff.read). Search and status filter are a plain GET form. Cards on phones, a table from md. */
export default async function StaffPage({ searchParams }: PageProps<"/staff">) {
  const staff = await requireStaff("staff.read");
  const t = await getTranslations("staff");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const status =
    params.status === "active" || params.status === "deactivated" ? params.status : undefined;
  const rows = await listStaff(q || undefined, status);
  const canManage = staff.permissions.includes("staff.manage");

  return (
    <StaffShell staff={staff}>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          canManage && (
            <Link href="/staff/invite" className={primaryButton}>
              <UserPlus aria-hidden="true" className="size-4" />
              {t("invite")}
            </Link>
          )
        }
      />
      <form
        method="get"
        className={cn(
          card,
          "mt-4 grid gap-3 p-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end md:mt-6",
        )}
      >
        <label className={fieldLabel}>
          {t("searchLabel")}
          <span className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 mt-0.5 size-4 -translate-y-1/2 text-muted"
            />
            <input
              name="q"
              type="search"
              defaultValue={q}
              maxLength={100}
              className={cn(field, "pl-9")}
            />
          </span>
        </label>
        <label className={fieldLabel}>
          {t("statusLabel")}
          <select name="status" defaultValue={status ?? ""} className={field}>
            <option value="">{t("statusAll")}</option>
            <option value="active">{t("status.active")}</option>
            <option value="deactivated">{t("status.deactivated")}</option>
          </select>
        </label>
        <button type="submit" className={secondaryButton}>
          {t("filter")}
        </button>
      </form>
      {rows[0]?.truncated && <p className="mt-3 text-sm text-body">{t("truncated")}</p>}
      {rows.length === 0 ? (
        <div className={cn(card, "mt-4 p-5 text-center md:mt-6 md:p-8")}>
          <p className="text-body">{t("empty")}</p>
        </div>
      ) : (
        <>
          {/* Phones: one card per person */}
          <ul className="mt-3 space-y-3 md:mt-4 md:hidden">
            {rows.map((row) => (
              <li key={row.user_id} className={cn(card, "relative p-4")}>
                <div className="flex items-start gap-3">
                  <StaffAvatar name={row.display_name} />
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/staff/${row.user_id}`}
                      className="font-semibold text-ink after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-blue"
                    >
                      {row.display_name}
                    </Link>
                    <p className="truncate text-sm text-body">{row.login_email}</p>
                  </div>
                  <ChevronRight aria-hidden="true" className="mt-2 size-5 text-muted" />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <RoleChips roles={roleChips(row.roles)} />
                  <StatusLabel status={row.status} />
                </div>
              </li>
            ))}
          </ul>

          {/* md+: table */}
          <div
            className={cn(card, "mt-3 hidden overflow-x-auto md:mt-4 md:block")}
            role="region"
            aria-label={t("title")}
            tabIndex={0}
          >
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className={tableHead}>
                <tr>
                  <th scope="col" className="px-4 py-3">
                    {t("colName")}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t("colRoles")}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t("colStatus")}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t("colLastSignIn")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.user_id} className="border-t border-line hover:bg-tint-blue-soft/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <StaffAvatar name={row.display_name} className="size-9" />
                        <div className="min-w-0">
                          <Link
                            href={`/staff/${row.user_id}`}
                            className="font-semibold text-brand-blue hover:underline"
                          >
                            {row.display_name}
                          </Link>
                          <p className="text-body">
                            <span className="sr-only">{t("colEmail")}: </span>
                            {row.login_email}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <RoleChips roles={roleChips(row.roles)} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusLabel status={row.status} />
                    </td>
                    <td className="px-4 py-3 text-body">
                      {row.last_sign_in_at ? formatDateTime(row.last_sign_in_at) : t("never")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </StaffShell>
  );
}

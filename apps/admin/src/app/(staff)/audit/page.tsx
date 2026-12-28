import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { card, field, fieldLabel, secondaryButton } from "@/lib/ui";
import { AuditTable } from "@/features/audit/components/audit-table";
import { requireStaff } from "@/features/gate/require-staff";
import { AUDIT_ACTIONS } from "@/config/audit";
import { auditPage, listStaff, type AuditFilters } from "@/features/staff/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("audit");
  return { title: t("metaTitle") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Audit viewer (audit.read): staff and partner application events only, never patient events. */
export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  const staff = await requireStaff("audit.read");
  const t = await getTranslations("audit");
  const params = await searchParams;
  const pick = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const filters: AuditFilters = {};
  if ((AUDIT_ACTIONS as readonly string[]).includes(pick("action")))
    filters.action = pick("action");
  if (UUID.test(pick("actor"))) filters.actor = pick("actor");
  // Dates are IST calendar days; "to" includes the whole day.
  if (DAY.test(pick("from"))) filters.from = `${pick("from")}T00:00:00+05:30`;
  if (DAY.test(pick("to")))
    filters.to = new Date(
      new Date(`${pick("to")}T00:00:00+05:30`).getTime() + 86_400_000,
    ).toISOString();

  // Actor names need staff.read; without it the table shows "Partner", "Applicant", "Patient" or "System" only (BP0a B4).
  const [rows, people] = await Promise.all([
    auditPage(filters),
    staff.permissions.includes("staff.read") ? listStaff() : Promise.resolve([]),
  ]);
  const names = Object.fromEntries(people.map((p) => [p.user_id, p.display_name]));

  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("body")} />
      <form
        method="get"
        className={cn(
          card,
          "mt-4 grid gap-3 p-4 sm:grid-cols-2 md:mt-6 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end",
        )}
      >
        <label className={fieldLabel}>
          {t("from")}
          <input type="date" name="from" defaultValue={pick("from")} className={field} />
        </label>
        <label className={fieldLabel}>
          {t("to")}
          <input type="date" name="to" defaultValue={pick("to")} className={field} />
        </label>
        <label className={fieldLabel}>
          {t("action")}
          <select name="action" defaultValue={filters.action ?? ""} className={field}>
            <option value="">{t("actionAll")}</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className={fieldLabel}>
          {t("actor")}
          <select name="actor" defaultValue={filters.actor ?? ""} className={field}>
            <option value="">{t("actorAll")}</option>
            {people.map((p) => (
              <option key={p.user_id} value={p.user_id}>
                {p.display_name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={cn(secondaryButton, "sm:col-span-2 lg:col-span-1")}>
          {t("filter")}
        </button>
      </form>
      <AuditTable initial={rows} filters={filters} staffNames={names} pageSize={50} />
    </StaffShell>
  );
}

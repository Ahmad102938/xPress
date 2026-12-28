import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { card, tableHead } from "@/lib/ui";
import { requireStaff } from "@/features/gate/require-staff";
import { roleCatalog } from "@/features/staff/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("roles");
  return { title: t("metaTitle") };
}

/** Read-only roles x permissions matrix (staff.read). Roles are data (S5). */
export default async function RolesPage() {
  const staff = await requireStaff("staff.read");
  const t = await getTranslations("roles");
  const catalog = await roleCatalog();
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("body")} />
      <div
        className={cn(card, "relative mt-4 overflow-x-auto md:mt-6")}
        role="region"
        aria-label={t("title")}
        tabIndex={0}
      >
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className={tableHead}>
            <tr>
              <th scope="col" className="sticky left-0 bg-tint-blue-soft px-4 py-3">
                {t("permission")}
              </th>
              {catalog.roles.map((role) => (
                <th key={role.key} scope="col" className="px-3 py-3 text-center normal-case">
                  {role.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {catalog.permissions.map((permission) => (
              <tr key={permission.key} className="border-t border-line hover:bg-tint-blue-soft/60">
                <th scope="row" className="sticky left-0 bg-panel px-4 py-3 font-normal">
                  <span className="block font-mono text-xs text-body">{permission.key}</span>
                  <span className="text-ink">{permission.description}</span>
                </th>
                {catalog.roles.map((role) => {
                  const has = role.permissions.includes(permission.key);
                  return (
                    <td key={role.key} className="px-3 py-2 text-center">
                      {has ? (
                        <span className="mx-auto inline-flex size-7 items-center justify-center rounded-full bg-tint-green">
                          <Check
                            aria-hidden="true"
                            className="size-4 text-green-ink"
                            strokeWidth={3}
                          />
                        </span>
                      ) : (
                        <Minus aria-hidden="true" className="mx-auto size-4 text-muted" />
                      )}
                      <span className="sr-only">{has ? t("has") : t("hasNot")}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </StaffShell>
  );
}

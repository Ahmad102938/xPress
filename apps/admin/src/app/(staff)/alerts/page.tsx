import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { alertList, hasAlerts } from "@/features/alerts/data";
import { AlertList } from "@/features/alerts/components/alert-list";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("alerts");
  return { title: t("title") };
}

/** Staff alerts (docs/specs/shop-partner-p2-staff-alerts-escalation.md §5.1). Reviewers only. */
export default async function AlertsPage() {
  const staff = await requireStaff();
  if (!hasAlerts(staff.permissions)) forbidden();
  const t = await getTranslations("alerts");
  const rows = await alertList();
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {rows === null ? (
        <InlineAlert className="mt-4 md:mt-6">{t("unavailable")}</InlineAlert>
      ) : (
        <AlertList rows={rows} />
      )}
    </StaffShell>
  );
}

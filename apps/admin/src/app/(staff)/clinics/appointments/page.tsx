import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { BookingSwitch } from "@/features/appointments/booking-switch";
import { appointmentList, bookingOpen } from "@/features/appointments/data";
import { ClinicsTabs } from "@/features/clinics/components/clinics-tabs";
import { requireStaff } from "@/features/gate/require-staff";
import { formatDateTime } from "@/lib/age";
import { card, tableHead, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("appointments");
  return { title: t("metaTitle") };
}

/** C7a: appointments, read-only and without patient details; the booking switch for the Super Admin. */
export default async function AppointmentsPage({
  searchParams,
}: PageProps<"/clinics/appointments">) {
  const staff = await requireStaff("partner.clinic.read");
  const t = await getTranslations("appointments");
  const canSwitch = staff.permissions.includes("settings.manage");
  const attention = (await searchParams).show === "attention";
  const [rows, open] = await Promise.all([
    appointmentList(attention),
    canSwitch ? bookingOpen() : Promise.resolve(null),
  ]);
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mt-6">
        <ClinicsTabs current="appointments" />
      </div>
      {canSwitch && open !== null && (
        <div className="mt-4">
          <BookingSwitch open={open} />
        </div>
      )}
      <nav aria-label={t("filterLabel")} className="mt-4 flex flex-wrap gap-2">
        <Link
          href="/clinics/appointments"
          aria-current={!attention ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-semibold ${!attention ? "border-brand-blue bg-tint-blue-soft text-brand-blue" : "border-line text-ink"}`}
        >
          {t("all")}
        </Link>
        <Link
          href="/clinics/appointments?show=attention"
          aria-current={attention ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-semibold ${attention ? "border-brand-blue bg-tint-blue-soft text-brand-blue" : "border-line text-ink"}`}
        >
          {t("attentionFilter")}
        </Link>
      </nav>
      {rows === null ? (
        <InlineAlert variant="error" className="mt-6">
          {t("loadError")}
        </InlineAlert>
      ) : rows.length === 0 ? (
        <p className={`${card} mt-6 p-5 text-body`}>{t("empty")}</p>
      ) : (
        <div className={`${card} mt-6 overflow-x-auto`}>
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className={tableHead}>
              <tr>
                <th scope="col" className="px-4 py-3">
                  {t("when")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("doctor")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("clinic")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("statusLabel")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2 text-ink">
                    {formatDateTime(a.startsAt)}
                    <span className="block text-xs text-body">{a.reference}</span>
                  </td>
                  <td className="px-4 py-2">
                    <Link href={`/doctors/${a.doctor.id}`} className={textLink}>
                      {a.doctor.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <Link href={`/clinics/${a.clinic.id}`} className={textLink}>
                      {a.clinic.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-ink">
                    {t(`status.${a.status}` as never)}
                    {a.needsAttention && (
                      <span className="block text-xs font-semibold text-ink">
                        {t("needsAttention")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </StaffShell>
  );
}

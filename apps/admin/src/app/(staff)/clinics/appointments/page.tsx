import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert, X } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { cn, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { BookingSwitch } from "@/features/appointments/booking-switch";
import {
  APPOINTMENT_FILTERS,
  appointmentList,
  bookingOpen,
  parseAppointmentFilter,
  parsePartnerId,
  type AppointmentFilter,
} from "@/features/appointments/data";
import { StatusPill } from "@/features/appointments/status-pill";
import { ClinicsTabs } from "@/features/clinics/components/clinics-tabs";
import { requireStaff } from "@/features/gate/require-staff";
import { formatDateTime } from "@/lib/age";
import { card, focusRing, tableHead, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("appointments");
  return { title: t("metaTitle") };
}

/** The list URL for a filter, keeping the clinic or doctor the page is narrowed to. */
function listHref(filter: AppointmentFilter, partner: string | null): string {
  const q = new URLSearchParams();
  if (filter !== "all") q.set("status", filter);
  if (partner) q.set("partner", partner);
  const s = q.toString();
  return s ? `/clinics/appointments?${s}` : "/clinics/appointments";
}

/**
 * C7a: appointments, read-only and without patient details; the booking switch for the Super Admin.
 * Filters by status (`?status=`) and by one clinic or doctor (`?partner=`, from their admin pages).
 */
export default async function AppointmentsPage({
  searchParams,
}: PageProps<"/clinics/appointments">) {
  const staff = await requireStaff("partner.clinic.read");
  const t = await getTranslations("appointments");
  const canSwitch = staff.permissions.includes("settings.manage");
  const sp = await searchParams;
  // `?show=attention` is the older link form; keep it working.
  const filter = parseAppointmentFilter(sp.show === "attention" ? "attention" : sp.status);
  const partner = parsePartnerId(sp.partner);
  const [rows, open] = await Promise.all([
    appointmentList(filter, partner),
    canSwitch ? bookingOpen() : Promise.resolve(null),
  ]);
  const first = rows?.[0];
  const partnerName =
    partner && first
      ? first.clinic.id === partner
        ? first.clinic.name
        : first.doctor.id === partner
          ? first.doctor.name
          : null
      : null;
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mt-4 md:mt-6">
        <ClinicsTabs current="appointments" />
      </div>
      {canSwitch && open !== null && (
        <div className="mt-3 md:mt-4">
          <BookingSwitch
            open={open}
            flagOn={getFlags().clinicBooking}
            local={process.env.NODE_ENV === "development"}
          />
        </div>
      )}
      {!canSwitch && <p className="mt-3 text-sm text-body md:mt-4">{t("noSwitchAccess")}</p>}

      {partner && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand-blue/30 bg-tint-blue-soft px-3 py-2 text-sm text-ink md:mt-4">
          <span className="font-semibold">
            {partnerName ? t("partnerFilter.named", { name: partnerName }) : t("partnerFilter.one")}
          </span>
          <Link
            href={listHref(filter, null)}
            className={cn(
              "inline-flex min-h-11 items-center gap-1 rounded-md px-2 font-semibold text-brand-blue hover:underline",
              focusRing,
            )}
          >
            <X aria-hidden="true" className="size-4" />
            {t("partnerFilter.clear")}
          </Link>
        </div>
      )}

      <nav
        aria-label={t("filterLabel")}
        className="relative -mx-4 mt-3 overflow-x-auto px-4 sm:mx-0 sm:px-0 md:mt-4"
      >
        <ul className="flex min-w-max gap-2">
          {APPOINTMENT_FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={listHref(f, partner)}
                aria-current={f === filter ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold",
                  focusRing,
                  f === filter
                    ? "border-brand-blue bg-brand-blue text-white"
                    : "border-line bg-panel text-ink hover:bg-tint-blue-soft",
                )}
              >
                {f === "attention" && <TriangleAlert aria-hidden="true" className="size-4" />}
                {t(`filters.${f}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {rows === null ? (
        <InlineAlert variant="error" className="mt-4 md:mt-6">
          {t("loadError")}
        </InlineAlert>
      ) : rows.length === 0 ? (
        <p className={`${card} mt-3 p-4 text-body md:mt-4 md:p-5`}>
          {filter === "all" && !partner ? t("empty") : t("emptyFiltered")}
        </p>
      ) : (
        <>
          <p className="mt-3 text-sm text-body md:mt-4">{t("shown", { count: rows.length })}</p>
          <div className={`${card} relative mt-2 overflow-x-auto`}>
            <table className="w-full min-w-[640px] text-left text-sm">
              <caption className="sr-only">{t("caption")}</caption>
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
                  <tr
                    key={a.id}
                    className={cn(
                      a.needsAttention && "bg-warning-bg/60",
                      "hover:bg-tint-blue-soft/50",
                    )}
                  >
                    <td className="px-4 py-2 text-ink">
                      <span className="font-semibold">{formatDateTime(a.startsAt)}</span>
                      <span className="block font-mono text-xs text-body">{a.reference}</span>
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
                    <td className="px-4 py-2">
                      <StatusPill status={a.status} label={t(`status.${a.status}` as never)} />
                      {a.needsAttention && (
                        <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-ink">
                          <TriangleAlert aria-hidden="true" className="size-3.5 text-warning" />
                          {t("needsAttention")}
                        </span>
                      )}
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

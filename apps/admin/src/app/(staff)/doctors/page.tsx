import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { doctorList } from "@/features/doctors/data";
import { DoctorsTabs } from "@/features/doctors/components/doctors-tabs";
import { card, field, secondaryButton, tableHead, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("doctors.list");
  return { title: t("metaTitle") };
}

/** C3a: approved and suspended independent doctors. Guarded by partner.doctor.read. */
export default async function DoctorsPage({ searchParams }: PageProps<"/doctors">) {
  const staff = await requireStaff("partner.doctor.read");
  const t = await getTranslations("doctors.list");
  const raw = (await searchParams).q;
  const q = typeof raw === "string" && raw.trim().length >= 2 ? raw.trim().slice(0, 60) : null;
  const rows = await doctorList(q);
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mt-4 md:mt-6">
        <DoctorsTabs current="doctors" />
      </div>
      <form
        role="search"
        className={`${card} mt-3 flex flex-wrap items-end gap-3 p-4 md:mt-4`}
        action="/doctors"
      >
        <label className="flex min-w-0 flex-1 flex-col text-sm font-semibold text-ink sm:min-w-56">
          {t("search")}
          <input name="q" defaultValue={q ?? ""} maxLength={60} className={field} />
        </label>
        <button type="submit" className={secondaryButton}>
          <Search aria-hidden="true" className="size-4" />
          {t("searchButton")}
        </button>
      </form>
      {"error" in rows ? (
        <InlineAlert variant="error" className="mt-4 md:mt-6">
          {t("loadError")}
        </InlineAlert>
      ) : rows.length === 0 ? (
        <p className={`${card} mt-4 p-4 text-body md:mt-6 md:p-5`}>
          {q ? t("noMatch") : t("empty")}
        </p>
      ) : (
        <div className={`${card} relative mt-4 overflow-x-auto md:mt-6`}>
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead className={tableHead}>
              <tr>
                <th scope="col" className="px-4 py-3">
                  {t("name")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("speciality")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("mode")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("registration")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("verified")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2">
                    <Link href={`/doctors/${r.id}`} className={textLink}>
                      {r.name}
                    </Link>
                    <span className="block text-xs text-body">
                      {r.reference}
                      {r.applicationStatus === "suspended" ? ` · ${t("suspended")}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-ink">{r.speciality ?? "—"}</td>
                  <td className="px-4 py-2 text-ink">
                    {r.consultMode ? t(`modes.${r.consultMode}` as never) : "—"}
                  </td>
                  <td className="px-4 py-2 text-ink">
                    {r.registrationVerified ? t("checked") : t("notChecked")}
                  </td>
                  <td className="px-4 py-2 text-ink">
                    {r.verified ? t("yes") : t("no")}
                    {r.pendingChanges > 0 && (
                      <span className="block text-xs font-semibold text-deep-blue">
                        {t("pendingChanges", { count: r.pendingChanges })}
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

import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { clinicList } from "@/features/clinics/data";
import { ClinicsTabs } from "@/features/clinics/components/clinics-tabs";
import { card, field, secondaryButton, tableHead, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("clinics.list");
  return { title: t("metaTitle") };
}

/** C2b-2: approved and suspended clinics (pending changes first). Guarded by partner.clinic.read. */
export default async function ClinicsPage({ searchParams }: PageProps<"/clinics">) {
  const staff = await requireStaff("partner.clinic.read");
  const t = await getTranslations("clinics.list");
  const tLic = await getTranslations("clinics.licence");
  const tState = await getTranslations("clinics.profileStates");
  const tLife = await getTranslations("clinics.lifecycle.states");
  const raw = (await searchParams).q;
  const q = typeof raw === "string" && raw.trim().length >= 2 ? raw.trim().slice(0, 60) : null;
  const rows = await clinicList(q);
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mt-4 md:mt-6">
        <ClinicsTabs current="clinics" />
      </div>
      <form
        role="search"
        className={`${card} mt-3 flex flex-wrap items-end gap-3 p-4 md:mt-4`}
        action="/clinics"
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
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className={tableHead}>
              <tr>
                <th scope="col" className="px-4 py-3">
                  {t("name")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("city")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("team")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("licence")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("profile")}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t("pending")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2">
                    <Link href={`/clinics/${r.id}`} className={textLink}>
                      {r.name}
                    </Link>
                    <span className="block text-xs text-body">
                      {r.reference}
                      {r.applicationStatus === "suspended" ? ` · ${t("suspended")}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-ink">{r.city ?? "—"}</td>
                  <td className="px-4 py-2 text-ink">{r.teamSize}</td>
                  <td className="px-4 py-2 text-ink">
                    {tLic(r.licenceStatus)}
                    {r.licenceVerified ? ` · ${tLic("verified")}` : ""}
                  </td>
                  <td className="px-4 py-2 text-ink">
                    {tState.has(r.profileState as never)
                      ? tState(r.profileState as never)
                      : r.profileState}
                    {r.lifecycle !== "open" && (
                      <span className="block text-xs font-semibold text-ink">
                        {tLife(r.lifecycle)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2 font-semibold text-ink">{r.pending}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </StaffShell>
  );
}

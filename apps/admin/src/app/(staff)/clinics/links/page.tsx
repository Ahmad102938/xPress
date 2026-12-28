import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { InlineAlert, cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { ClinicsTabs } from "@/features/clinics/components/clinics-tabs";
import { requireStaff } from "@/features/gate/require-staff";
import { LinksList } from "@/features/links/components/links-list";
import { LINK_STATES, linkList, type LinkState } from "@/features/links/data";
import { card } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("links");
  return { title: t("metaTitle") };
}

/** C4 (docs/specs/clinic-c4-doctor-links.md §8): doctor-clinic links; partner.clinic.read. */
export default async function LinksPage({ searchParams }: PageProps<"/clinics/links">) {
  const staff = await requireStaff("partner.clinic.read");
  const t = await getTranslations("links");
  const raw = (await searchParams).state;
  const state =
    typeof raw === "string" && (LINK_STATES as readonly string[]).includes(raw)
      ? (raw as LinkState)
      : null;
  const rows = await linkList(state, null);
  const filters: (LinkState | null)[] = [null, "pending_hcq", "pending_party", "active", "ended"];
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mt-4 md:mt-6">
        <ClinicsTabs current="links" />
      </div>
      <nav aria-label={t("filterLabel")} className="mt-3 flex flex-wrap gap-2 md:mt-4">
        {filters.map((f) => (
          <Link
            key={f ?? "all"}
            href={f ? `/clinics/links?state=${f}` : "/clinics/links"}
            aria-current={f === state ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-full border border-line px-3 text-sm font-semibold text-ink hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
              f === state && "border-brand-blue bg-tint-blue-soft text-brand-blue",
            )}
          >
            {f ? t(`states.${f}`) : t("all")}
          </Link>
        ))}
      </nav>
      {"error" in rows ? (
        <InlineAlert variant="error" className="mt-4 md:mt-6">
          {t("loadError")}
        </InlineAlert>
      ) : (
        <section aria-label={t("title")} className={`${card} mt-3 md:mt-4`}>
          <LinksList links={rows} reasonMinChars={staff.reasonMinChars} />
          {rows.length >= 200 && <p className="p-4 text-xs text-body">{t("limit")}</p>}
        </section>
      )}
    </StaffShell>
  );
}

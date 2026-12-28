import type { Metadata } from "next";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { LISTING_READ_PERMISSIONS, locationRequests } from "@/features/listings/data";
import { card, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("listings.requests");
  return { title: t("title") };
}

/** Pending location change requests (docs/specs/listing-l2-partner-pins.md §4.2), oldest first. */
export default async function LocationRequestsPage() {
  const staff = await requireStaff();
  if (!LISTING_READ_PERMISSIONS.some((p) => staff.permissions.includes(p))) forbidden();
  const t = await getTranslations("listings.requests");
  const tTypes = await getTranslations("listings.types");
  const rows = await locationRequests();
  return (
    <StaffShell staff={staff}>
      <Link href="/listings" className={cn(textLink, "-ml-1 px-1")}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {rows === null ? (
        <InlineAlert className="mt-3 md:mt-4">{t("loadError")}</InlineAlert>
      ) : rows.length === 0 ? (
        <p className={cn(card, "mt-4 p-4 text-body md:mt-6 md:p-5")}>{t("empty")}</p>
      ) : (
        <ul className={cn(card, "mt-4 divide-y divide-line md:mt-6")}>
          {rows.map((row) => (
            <li key={row.id}>
              <Link
                href={`/listings/requests/${row.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink">{row.name ?? row.reference}</span>
                  <span className="block text-sm text-body">
                    {tTypes(row.type as "shop")} · {row.reference}
                  </span>
                </span>
                <span className="text-sm text-body">
                  {new Date(row.created_at).toLocaleDateString("en-IN")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </StaffShell>
  );
}

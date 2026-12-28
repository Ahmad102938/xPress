import type { Metadata } from "next";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { headers } from "next/headers";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { RequestDecision } from "@/features/listings/components/request-decision";
import { LISTING_READ_PERMISSIONS, locationRequest } from "@/features/listings/data";
import { card, textLink } from "@/lib/ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("listings.requests");
  return { title: t("detailTitle") };
}

/** One location change request (L2 §4.2): old and new pin, the partner's reason, Approve / Reject. */
export default async function LocationRequestPage({
  params,
}: PageProps<"/listings/requests/[id]">) {
  const staff = await requireStaff();
  if (!LISTING_READ_PERMISSIONS.some((p) => staff.permissions.includes(p))) forbidden();
  const { id } = await params;
  if (!UUID.test(id)) forbidden();
  const r = await locationRequest(id);
  if (r === "not_found") forbidden();
  const t = await getTranslations("listings.requests");
  const tTypes = await getTranslations("listings.types");
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const pending = r.status === "pending";
  return (
    <StaffShell staff={staff}>
      <Link href="/listings/requests" className={cn(textLink, "-ml-1 px-1")}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("backToList")}
      </Link>
      <PageHeader
        title={r.name ?? r.reference}
        description={`${tTypes(r.type as "shop")} · ${r.reference}`}
      />
      <div className="mt-4 grid gap-3.5 md:mt-6 md:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <section aria-labelledby="request-map-title" className={cn(card, "p-4 md:p-5")}>
          <h2 id="request-map-title" className="text-lg font-bold">
            {t("mapTitle")}
          </h2>
          <p className="mt-1 text-sm text-body">
            <span className="font-semibold text-ink">{t("address")}: </span>
            {r.address ?? "—"}
          </p>
          {!r.address_current && pending && (
            <p className="mt-1 text-sm font-semibold text-warning">{t("addressChanged")}</p>
          )}
          <div className="mt-3">
            <RequestDecision
              requestId={r.id}
              oldPin={r.old_pin ? { lat: r.old_pin.lat, lng: r.old_pin.lng } : null}
              newPin={r.new_pin}
              canDecide={pending && r.can_decide}
              reasonMinChars={staff.reasonMinChars}
              nonce={nonce}
            />
          </div>
        </section>
        <aside className={cn(card, "h-fit p-4 md:p-5")}>
          <h2 className="text-lg font-bold">{t("statusTitle")}</h2>
          <p className="mt-1 font-semibold text-ink">
            {t(`status.${r.status}` as "status.pending")}
          </p>
          <p className="mt-2 text-sm text-body">
            <span className="font-semibold text-ink">{t("reason")}: </span>
            {r.reason}
          </p>
          {r.decision_reason && (
            <p className="mt-2 text-sm text-body">
              <span className="font-semibold text-ink">{t("decisionReason")}: </span>
              {r.decision_reason}
            </p>
          )}
          {!r.can_decide && pending && (
            <p className="mt-2 text-sm text-body">{r.is_self ? t("ownRecord") : t("readOnly")}</p>
          )}
          <Link href={`/listings/${r.reference}`} className={cn(textLink, "mt-3 text-sm")}>
            {t("openListing")}
          </Link>
        </aside>
      </div>
    </StaffShell>
  );
}

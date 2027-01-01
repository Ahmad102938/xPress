import type { Metadata } from "next";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { headers } from "next/headers";
import { ArrowLeft, ArrowRight, Clock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { HideControls } from "@/features/listings/components/hide-controls";
import { PinEditor } from "@/features/listings/components/pin-editor";
import {
  LISTING_READ_PERMISSIONS,
  listingDetail,
  locationRequests,
} from "@/features/listings/data";
import { card, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("listings");
  return { title: t("detailTitle") };
}

const RECORD_PAGES = {
  shop: "shops",
  clinic: "clinics",
  independent_doctor: "doctors",
} as const;

/** One listing (L1 §5.1): status and reasons, pin editor, hide/show. Missing or not permitted → no access. */
export default async function ListingPage({ params }: PageProps<"/listings/[reference]">) {
  const staff = await requireStaff();
  if (!LISTING_READ_PERMISSIONS.some((p) => staff.permissions.includes(p))) forbidden();
  const { reference } = await params;
  if (!/^(SHP|CLN|DOC)-[A-Z2-9]{6}$/.test(reference)) forbidden();
  const detail = await listingDetail(reference);
  if (detail === "not_found") forbidden();
  const t = await getTranslations("listings");
  // L2: a pending partner pin change is decided on its own page; flag it here so staff do not confirm
  // the address pin by mistake.
  const pendingPin =
    detail.type === "independent_doctor"
      ? null
      : ((await locationRequests())?.find((row) => row.application_id === detail.application_id) ??
        null);
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <StaffShell staff={staff}>
      <Link href="/listings" className={cn(textLink, "-ml-1 px-1")}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>
      <PageHeader
        title={detail.name ?? detail.reference}
        description={`${t(`types.${detail.type}`)} · ${detail.reference}`}
      />
      <div className="mt-4 grid gap-3.5 md:mt-6 md:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <section aria-labelledby="pin-title" className={cn(card, "p-4 md:p-5")}>
          <h2 id="pin-title" className="text-lg font-bold">
            {t("pinTitle")}
          </h2>
          {detail.type === "independent_doctor" ? (
            <p className="mt-2 text-body">{t("doctorNoMap")}</p>
          ) : (
            <>
              <p className="mt-1 text-sm text-body">
                <span className="font-semibold text-ink">
                  {t(detail.type === "shop" ? "addressShop" : "addressClinic")}:{" "}
                </span>
                {detail.address ?? "—"}
              </p>
              {pendingPin && (
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-tint-cream px-3 py-2 text-sm text-ink ring-1 ring-line">
                  <Clock aria-hidden="true" className="size-4 shrink-0 text-warning" />
                  <span className="min-w-0 flex-1">
                    {t("pendingRequest", {
                      date: new Date(pendingPin.created_at).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }),
                    })}
                  </span>
                  <Link href={`/listings/requests/${pendingPin.id}`} className={textLink}>
                    {t("reviewRequest")}
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                </div>
              )}
              <div className="mt-3">
                <PinEditor
                  applicationId={detail.application_id}
                  addressKey={detail.address_key ?? ""}
                  initial={detail.pin ? { ...detail.pin, current: detail.pin_current } : null}
                  canDecide={detail.can_decide}
                  nonce={nonce}
                />
              </div>
            </>
          )}
        </section>
        <aside className="flex flex-col gap-4">
          <section aria-labelledby="status-title" className={cn(card, "p-4 md:p-5")}>
            <h2 id="status-title" className="text-lg font-bold">
              {t("statusTitle")}
            </h2>
            <p className="mt-2 font-semibold text-ink">
              {detail.listed ? t("state.listed") : t("state.notListed")}
            </p>
            {detail.reasons.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-sm text-body">
                {detail.reasons.map((r) => (
                  <li key={r}>{t.has(`reasons.${r}` as never) ? t(`reasons.${r}` as never) : r}</li>
                ))}
              </ul>
            )}
            {detail.hidden_info && (
              <p className="mt-2 text-sm text-body">
                {t("hiddenBy", {
                  name: detail.hidden_info.by.name ?? "HCQ",
                  reason: detail.hidden_info.reason,
                })}
              </p>
            )}
            {detail.partner_id && (
              <Link
                href={`/${RECORD_PAGES[detail.type]}/${detail.partner_id}`}
                className={cn(textLink, "mt-2")}
              >
                {t(`openRecord.${detail.type}`)}
              </Link>
            )}
          </section>
          {detail.can_decide ? (
            <section aria-labelledby="hide-title" className={cn(card, "p-4 md:p-5")}>
              <h2 id="hide-title" className="text-lg font-bold">
                {t("hide.title")}
              </h2>
              <p className="mt-1 text-sm text-body">{t("hide.help")}</p>
              <div className="mt-3">
                <HideControls
                  applicationId={detail.application_id}
                  hidden={detail.hidden}
                  reasonMinChars={staff.reasonMinChars}
                />
              </div>
            </section>
          ) : (
            <p role="note" className={cn(card, "p-4 text-sm")}>
              {detail.is_self ? t("ownRecord") : t("readOnly")}
            </p>
          )}
        </aside>
      </div>
    </StaffShell>
  );
}

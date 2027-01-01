import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, TriangleAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { PartnerLinks } from "@/features/links/components/partner-links";
import { ClinicChanges, VerifyLicenceButton } from "@/features/clinics/components/clinic-changes";
import { ClinicFacilities } from "@/features/clinics/components/clinic-facilities";
import { ClinicLifecycle } from "@/features/clinics/components/clinic-lifecycle";
import { ClinicOwnership } from "@/features/clinics/components/clinic-ownership";
import { ClinicPhotos } from "@/features/clinics/components/clinic-photos";
import { ClinicReview } from "@/features/clinics/components/clinic-review";
import { ClinicsTabs } from "@/features/clinics/components/clinics-tabs";
import { clinicDetail } from "@/features/clinics/data";
import { DirectoryStatus } from "@/features/listings/components/directory-status";
import { card, secondaryButton, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("clinics.detail");
  return { title: t("metaTitle") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** C2b-2: one clinic: team, licence (Verify), change requests (Approve / Reject). partner.clinic.read. */
export default async function ClinicPage({ params }: PageProps<"/clinics/[id]">) {
  const staff = await requireStaff("partner.clinic.read");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const detail = await clinicDetail(id);
  const t = await getTranslations("clinics.detail");
  const tLic = await getTranslations("clinics.licence");
  const tAppt = await getTranslations("appointments");
  if ("error" in detail) {
    if (detail.error === "not_found") notFound();
    if (detail.error === "not_authorised") forbidden();
    return (
      <StaffShell staff={staff}>
        <InlineAlert variant="error">{t("loadError")}</InlineAlert>
      </StaffShell>
    );
  }
  const l = detail.licence;
  return (
    <StaffShell staff={staff}>
      <Link href="/clinics" className={textLink}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>
      <PageHeader
        title={detail.name}
        description={`${detail.reference}${detail.city ? ` · ${detail.city}` : ""}`}
        actions={
          staff.permissions.includes("partner.clinic.read") && (
            <Link
              href={`/clinics/appointments?partner=${encodeURIComponent(id)}`}
              className={secondaryButton}
            >
              <CalendarClock aria-hidden="true" className="size-4" />
              {tAppt("seeAppointments")}
            </Link>
          )
        }
      />
      <div className="mt-3 md:mt-4">
        <ClinicsTabs current="clinics" />
      </div>
      {detail.ownerDeletionRequested && (
        <p
          role="note"
          className={`${card} mt-3 flex items-start gap-2 p-4 text-sm text-ink md:mt-4`}
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          {t("ownerDeletion")}
        </p>
      )}
      <div className="mt-4 grid gap-3.5 md:mt-6 md:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4 md:space-y-6">
          <ClinicLifecycle
            clinicId={detail.id}
            lifecycle={detail.lifecycle}
            canDecide={detail.canDecide}
            reasonMinChars={staff.reasonMinChars}
          />
          <ClinicOwnership
            clinicId={detail.id}
            transfer={detail.ownerTransfer}
            candidates={detail.transferCandidates}
            canDecide={detail.canDecide && detail.lifecycle.state !== "closed"}
            reasonMinChars={staff.reasonMinChars}
          />
          <ClinicReview
            clinicId={detail.id}
            review={detail.review}
            canDecide={detail.canDecide}
            reasonMinChars={staff.reasonMinChars}
          />
          <ClinicChanges
            clinicId={detail.id}
            changes={detail.changes}
            canDecide={detail.canDecide}
            reasonMinChars={staff.reasonMinChars}
          />
          <ClinicPhotos
            clinicId={detail.id}
            photos={detail.photos}
            canDecide={detail.canDecide}
            reasonMinChars={staff.reasonMinChars}
          />
          <ClinicFacilities
            clinicId={detail.id}
            detail={detail}
            canDecide={detail.canDecide}
            reasonMinChars={staff.reasonMinChars}
          />
          <PartnerLinks partnerId={detail.id} reasonMinChars={staff.reasonMinChars} />
          <section aria-labelledby="licence-title" className={`${card} p-4 sm:p-5`}>
            <h2 id="licence-title" className="text-lg font-bold text-ink">
              {t("licenceTitle")}
            </h2>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-body">{t("licenceNumber")}</dt>
                <dd className="text-ink">{l.number ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-body">{t("licenceAuthority")}</dt>
                <dd className="text-ink">{l.authority ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-body">{t("licenceExpiry")}</dt>
                <dd className="text-ink">{l.expiresOn ?? t("noExpiry")}</dd>
              </div>
              <div>
                <dt className="text-body">{t("licenceStatus")}</dt>
                <dd className="text-ink">
                  {tLic(l.status)}
                  {l.verifiedOn
                    ? ` · ${t("verifiedOn", { date: l.verifiedOn })}`
                    : ` · ${t("notVerified")}`}
                </dd>
              </div>
            </dl>
            {detail.canDecide && l.number && !l.verifiedOn && (
              <div className="mt-3">
                <VerifyLicenceButton clinicId={detail.id} />
              </div>
            )}
            {detail.workspaceId && (
              <Link href={`/queues/clinic/${detail.workspaceId}`} className={`${textLink} mt-2`}>
                {t("application")}
              </Link>
            )}
          </section>
        </div>
        <div className="min-w-0 space-y-4 md:space-y-6">
          <section aria-labelledby="team-title" className={`${card} p-4 sm:p-5`}>
            <h2 id="team-title" className="text-lg font-bold text-ink">
              {t("teamTitle")}
            </h2>
            <ul className="mt-2 divide-y divide-line text-sm">
              {detail.team.map((m, i) => (
                <li key={i} className="flex justify-between gap-3 py-2">
                  <span className="text-ink">{m.name ?? t("invited")}</span>
                  <span className="text-body">
                    {t(
                      m.role === "clinic_admin"
                        ? "roles.clinic_admin"
                        : m.role === "clinic_staff"
                          ? "roles.clinic_staff"
                          : "roles.registered",
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          {detail.workspaceId && <DirectoryStatus applicationId={detail.workspaceId} />}
        </div>
      </div>
    </StaffShell>
  );
}

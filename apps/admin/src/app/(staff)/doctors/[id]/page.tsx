import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, TriangleAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { DoctorsTabs } from "@/features/doctors/components/doctors-tabs";
import { DoctorChanges } from "@/features/doctors/components/doctor-changes";
import { DoctorEntries } from "@/features/doctors/components/doctor-entries";
import { DoctorPhoto } from "@/features/doctors/components/doctor-photo";
import { TimingsSection } from "@/features/doctors/components/timings-section";
import { VerificationPanel } from "@/features/doctors/components/verification-panel";
import { PartnerLinks } from "@/features/links/components/partner-links";
import { doctorDetail } from "@/features/doctors/data";
import { DirectoryStatus } from "@/features/listings/components/directory-status";
import { BookingStatePanel } from "@/features/doctors/components/booking-state-panel";
import { card, secondaryButton, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("doctors.detail");
  return { title: t("metaTitle") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** C3a: one independent doctor; C3b-1 verification; C3b-2 change requests. partner.doctor.read. */
export default async function DoctorPage({ params }: PageProps<"/doctors/[id]">) {
  const staff = await requireStaff("partner.doctor.read");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const d = await doctorDetail(id);
  const t = await getTranslations("doctors.detail");
  const tList = await getTranslations("doctors.list");
  const tAppt = await getTranslations("appointments");
  if ("error" in d) {
    if (d.error === "not_found") notFound();
    if (d.error === "not_authorised") forbidden();
    return (
      <StaffShell staff={staff}>
        <InlineAlert variant="error">{t("loadError")}</InlineAlert>
      </StaffShell>
    );
  }
  const item = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="text-body">{label}</dt>
      <dd className="[overflow-wrap:anywhere] text-ink">{value || "—"}</dd>
    </div>
  );
  return (
    <StaffShell staff={staff}>
      <Link href="/doctors" className={textLink}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>
      <PageHeader
        title={d.name}
        description={`${d.reference}${d.speciality ? ` · ${d.speciality}` : ""}`}
        actions={
          staff.permissions.includes("partner.clinic.read") && (
            <Link
              href={`/clinics/appointments?partner=${encodeURIComponent(d.id)}`}
              className={secondaryButton}
            >
              <CalendarClock aria-hidden="true" className="size-4" />
              {tAppt("seeAppointments")}
            </Link>
          )
        }
      />
      <div className="mt-3 md:mt-4">
        <DoctorsTabs current="doctors" />
      </div>
      {d.deletionRequested && (
        <p
          role="note"
          className={`${card} mt-3 flex items-start gap-2 p-4 text-sm text-ink md:mt-4`}
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          {t("deletion")}
        </p>
      )}
      <div className="mt-4 grid gap-3.5 md:mt-6 md:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4 md:space-y-6">
          <section aria-labelledby="cred-title" className={`${card} p-4 sm:p-5`}>
            <h2 id="cred-title" className="text-lg font-bold text-ink">
              {t("credentials")}
            </h2>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {item(t("qualifications"), d.qualifications)}
              {item(
                t("registration"),
                [d.registrationNumber, d.stateCouncil, d.registrationYear]
                  .filter(Boolean)
                  .join(" · "),
              )}
              {item(t("education"), <DoctorEntries entries={d.education} />)}
              {item(
                t("photo"),
                <DoctorPhoto
                  doctorId={d.id}
                  fileId={d.photoFileId}
                  removedReason={d.photoRemovedReason}
                  canDecide={d.canDecide}
                  reasonMinChars={staff.reasonMinChars}
                />,
              )}
              {item(tList("mode"), d.consultMode ? tList(`modes.${d.consultMode}` as never) : null)}
              {item(
                tList("registration"),
                d.registrationVerified ? tList("checked") : tList("notChecked"),
              )}
            </dl>
            {d.workspaceId && (
              <Link href={`/queues/doctor/${d.workspaceId}`} className={`${textLink} mt-2`}>
                {t("application")}
              </Link>
            )}
          </section>
          <DoctorChanges
            doctorId={d.id}
            changes={d.changes}
            qualifications={d.qualifications}
            canDecide={d.canDecide}
            reasonMinChars={staff.reasonMinChars}
          />
          <PartnerLinks partnerId={d.id} reasonMinChars={staff.reasonMinChars} />
          <TimingsSection doctorId={d.id} />
          <section aria-labelledby="profile-title" className={`${card} p-4 sm:p-5`}>
            <h2 id="profile-title" className="text-lg font-bold text-ink">
              {t("profile")}
            </h2>
            <dl className="mt-3 grid gap-2 text-sm">
              {item(t("biography"), d.biography)}
              {item(t("languages"), d.languages.join(", "))}
              {item(t("experience"), d.yearsExperience === null ? null : String(d.yearsExperience))}
              {item(t("conditions"), d.conditions.join(", "))}
              {item(t("workHistory"), <DoctorEntries entries={d.experience} />)}
            </dl>
          </section>
        </div>
        <div className="min-w-0 space-y-4 md:space-y-6">
          <VerificationPanel doctor={d} reasonMinChars={staff.reasonMinChars} />
          {d.workspaceId && <DirectoryStatus applicationId={d.workspaceId} />}
          {/* BP0a B10.2: why patients can or cannot book this doctor. */}
          <BookingStatePanel partnerId={d.id} />
        </div>
      </div>
    </StaffShell>
  );
}

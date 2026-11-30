import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { PARTNER_TYPE_SLUGS, partnerTypeFromSlug } from "@acurexpress/core";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { applicationDetail } from "@/features/review/data";
import { ApplicationHeader } from "@/features/review/components/application-header";
import { DecisionPanel } from "@/features/review/components/decision-panel";
import { DocumentsCard } from "@/features/review/components/documents-card";
import { HistoryCard } from "@/features/review/components/history-card";
import { NotesPanel } from "@/features/review/components/notes-panel";
import { ReviewProvider } from "@/features/review/components/review-context";
import { SectionCards } from "@/features/review/components/section-cards";
import { card, textLink } from "@/lib/ui";
import { cn } from "@acurexpress/ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("review.decision");
  return { title: t("title") };
}

/**
 * One application (docs/specs/admin-a2-review-queues.md §9.2). Missing, other-type and malformed
 * ids all render the generic no-access content (A1: HTTP 200 + noindex).
 */
export default async function ApplicationPage({ params }: PageProps<"/queues/[type]/[id]">) {
  const { type: slug, id } = await params;
  const type = partnerTypeFromSlug(slug);
  if (!type) notFound();
  const staff = await requireStaff(`partner.${PARTNER_TYPE_SLUGS[type]}.read`);
  if (!UUID.test(id)) forbidden();
  const detail = await applicationDetail(id);
  if (detail === "not_found" || detail.application.partner_type !== type) forbidden();

  const t = await getTranslations("review");
  const tTypes = await getTranslations("partnerTypes");
  const typeLabel = tTypes(PARTNER_TYPE_SLUGS[type]);
  const readOnlyMessage = detail.is_self ? t("detail.ownApplication") : t("detail.readOnly");
  const decidable = detail.can_decide && detail.allowed_decisions.length > 0;

  return (
    <StaffShell staff={staff}>
      <Link href={`/queues/${slug}`} className={cn(textLink, "-ml-1 px-1")}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("detail.back", { type: typeLabel })}
      </Link>
      <div className="mt-2">
        <ApplicationHeader detail={detail} typeLabel={typeLabel} />
      </div>
      <ReviewProvider>
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="min-w-0 space-y-6">
            <SectionCards detail={detail} />
            <DocumentsCard
              documents={detail.documents}
              missing={detail.missing_documents}
              canDecide={detail.can_decide}
            />
          </div>
          <div className="min-w-0 space-y-6 lg:sticky lg:top-24">
            {decidable ? (
              <DecisionPanel
                applicationId={detail.application.id}
                allowed={detail.allowed_decisions}
                documents={detail.documents}
              />
            ) : (
              !detail.can_decide && (
                <p role="note" className={cn(card, "p-4 text-sm text-ink")}>
                  {readOnlyMessage}
                </p>
              )
            )}
            <HistoryCard detail={detail} />
            <NotesPanel
              applicationId={detail.application.id}
              notes={detail.notes}
              total={detail.notes_total}
              canAdd={!detail.is_self}
            />
          </div>
        </div>
      </ReviewProvider>
    </StaffShell>
  );
}

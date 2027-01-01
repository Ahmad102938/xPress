import type { Metadata } from "next";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { shopDetail, shopHistory } from "@/features/shops/data";
import { ChangeRequestsCard } from "@/features/shops/components/change-requests-card";
import { ShopDecisionPanel } from "@/features/shops/components/decision-panel";
import { FilesCard } from "@/features/shops/components/files-card";
import { HistoryTimeline } from "@/features/shops/components/history-timeline";
import { ShopCards } from "@/features/shops/components/shop-cards";
import { DirectoryStatus } from "@/features/listings/components/directory-status";
import { ShopHeader } from "@/features/shops/components/shop-header";
import { ShopsTabs } from "@/features/shops/components/shops-tabs";
import { card, textLink } from "@/lib/ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shops.detail");
  return { title: t("metaTitle") };
}

/**
 * One shop record (docs/specs/shop-partner-p1.md §13.2). Missing, foreign-type and malformed ids all
 * render the generic no-access content (A1: HTTP 200 + noindex), as A2 applications.
 */
export default async function ShopPage({ params }: PageProps<"/shops/[id]">) {
  const { id } = await params;
  const staff = await requireStaff("partner.shop.read");
  if (!UUID.test(id)) forbidden();
  const detail = await shopDetail(id);
  if (detail === "not_found") forbidden();
  const history = await shopHistory(id);
  const t = await getTranslations("shops.detail");
  const suspended = detail.effective_state === "suspended";
  const canDecide = detail.can_decide && !suspended;
  const note = detail.is_self ? t("ownRecord") : suspended ? t("suspendedNote") : t("readOnly");

  return (
    <StaffShell staff={staff}>
      <ShopsTabs current="profiles" />
      <Link href="/shops" className={cn(textLink, "mt-2 -ml-1 px-1")}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>
      <div className="mt-2">
        <ShopHeader detail={detail} />
      </div>
      <div className="mt-4 grid items-start gap-3.5 md:mt-6 md:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="min-w-0 space-y-3 md:space-y-4 lg:col-start-2 lg:row-start-1">
          {canDecide ? (
            <ShopDecisionPanel
              shopId={detail.id}
              state={detail.effective_state}
              reasonMinChars={staff.reasonMinChars}
              escalated={Boolean(detail.escalated_at)}
              senior={detail.can_decide_escalated ?? false}
            />
          ) : (
            <p role="note" className={cn(card, "flex items-start gap-3 p-4 text-sm text-ink")}>
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-blue" />
              {note}
            </p>
          )}
          {/* L1.3: is this shop in the patient directory, and if not, why. */}
          <DirectoryStatus applicationId={detail.application.id} />
        </div>
        <div className="min-w-0 space-y-4 md:space-y-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <ChangeRequestsCard
            requests={detail.change_requests}
            canDecide={canDecide}
            reasonMinChars={staff.reasonMinChars}
            senior={detail.can_decide_escalated ?? false}
          />
          <ShopCards
            detail={detail}
            canDecide={canDecide && !detail.is_self}
            reasonMinChars={staff.reasonMinChars}
          />
          <FilesCard files={detail.files} />
        </div>
        <div className="min-w-0 lg:col-start-2 lg:row-start-2">
          {/* Keyed on the newest row: a decision refreshes the page and the timeline starts over. */}
          <HistoryTimeline
            key={"error" in history ? "error" : (history.rows[0]?.id ?? "empty")}
            shopId={detail.id}
            initialRows={"error" in history ? [] : history.rows}
            initialNext={"error" in history ? null : history.next}
          />
        </div>
      </div>
    </StaffShell>
  );
}

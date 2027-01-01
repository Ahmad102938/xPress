import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { offerList, offerTargets } from "@/features/offers/data";
import { emptyOfferForm } from "@/features/offers/model";
import { OfferForm } from "@/features/offers/offer-form";
import { textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("offers");
  return { title: t("newTitle") };
}

/** OF1: a new draft. Nothing starts here. */
export default async function NewOfferPage() {
  const staff = await requireStaff("offers.manage");
  const t = await getTranslations("offers");
  // The list carries the share limit the form explains.
  const [list, targets] = await Promise.all([offerList("draft", 1), offerTargets()]);
  return (
    <StaffShell staff={staff}>
      <Link href="/offers" className={textLink}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>
      <PageHeader title={t("newTitle")} description={t("newBody")} />
      <div className="mt-4 md:mt-6">
        {list && targets ? (
          <OfferForm
            id={null}
            version={null}
            targets={targets}
            initial={emptyOfferForm(new Date())}
            maxSharePercent={list.settings.maxShareBps / 100}
          />
        ) : (
          <InlineAlert variant="error">{t("loadError")}</InlineAlert>
        )}
      </div>
    </StaffShell>
  );
}

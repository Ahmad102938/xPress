import type { Metadata } from "next";
import Link from "next/link";
import { Flag } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { ReviewDecisionButtons } from "@/features/reviews/components/review-decision";
import {
  parsePage,
  parseTab,
  REVIEW_TABS,
  reviewCounts,
  reviewList,
  type ReviewRow,
} from "@/features/reviews/data";
import { formatDateTime } from "@/lib/age";
import { card, focusRing, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reviews");
  return { title: t("title") };
}

/** DP4 (docs/specs/doctor-dp4-saved-and-reviews.md): HCQ reads patient reviews before they are public. */
export default async function ReviewsPage({ searchParams }: PageProps<"/reviews">) {
  const staff = await requireStaff("review.moderate");
  const t = await getTranslations("reviews");
  const sp = await searchParams;
  const tab = parseTab(sp.tab);
  const page = parsePage(sp.page);
  const [list, counts] = await Promise.all([reviewList(tab, page), reviewCounts()]);
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <nav
        aria-label={t("tabsLabel")}
        className="relative -mx-4 mt-4 overflow-x-auto px-4 sm:mx-0 sm:px-0 md:mt-6"
      >
        <ul className="flex min-w-max gap-2">
          {REVIEW_TABS.map((k) => {
            const count = k === "pending" || k === "reported" ? counts?.[k] : undefined;
            return (
              <li key={k}>
                <Link
                  href={`/reviews?tab=${k}`}
                  aria-current={k === tab ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold",
                    focusRing,
                    k === tab
                      ? "border-brand-blue bg-brand-blue text-white"
                      : "border-line bg-panel text-ink hover:bg-tint-blue-soft",
                  )}
                >
                  {t(`tabs.${k}`)}
                  {count !== undefined && <span className="tabular-nums">({count})</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {tab === "pending" && (
        <div className={`${card} mt-3 p-4 text-sm text-body md:mt-4`}>
          <p className="font-semibold text-ink">{t("checkTitle")}</p>
          <ul className="mt-1 list-disc pl-5">
            {(["health", "people", "abuse"] as const).map((k) => (
              <li key={k}>{t(`check.${k}`)}</li>
            ))}
          </ul>
        </div>
      )}

      {list === null ? (
        <InlineAlert variant="error" className="mt-4 md:mt-6">
          {t("unavailable")}
        </InlineAlert>
      ) : (
        <>
          {list.rows.length === 0 ? (
            <p className={`${card} mt-3 p-4 text-body md:mt-4 md:p-5`}>{t(`empty.${tab}`)}</p>
          ) : (
            <ul className="mt-3 grid gap-3 md:mt-4 md:gap-4">
              {list.rows.map((r) => (
                <ReviewItem
                  key={`${r.id}:${r.version}`}
                  r={r}
                  reasonMinChars={staff.reasonMinChars}
                />
              ))}
            </ul>
          )}
          {(page > 1 || list.more) && (
            <nav aria-label={t("pagesLabel")} className="mt-3 flex gap-4 md:mt-4">
              {page > 1 && (
                <Link className={textLink} href={`/reviews?tab=${tab}&page=${page - 1}`}>
                  {t("newer")}
                </Link>
              )}
              {list.more && (
                <Link className={textLink} href={`/reviews?tab=${tab}&page=${page + 1}`}>
                  {t("older")}
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </StaffShell>
  );
}

async function ReviewItem({ r, reasonMinChars }: { r: ReviewRow; reasonMinChars: number }) {
  const t = await getTranslations("reviews");
  const reported = r.reportState === "open";
  return (
    <li className={`${card} grid gap-2.5 p-4 md:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-base font-bold break-words text-ink">
          <Link href={`/doctors/${r.doctor.id}`} className={cn("hover:underline", focusRing)}>
            {r.doctor.name || r.doctor.reference}
          </Link>{" "}
          <span className="text-sm font-normal text-body">{r.doctor.reference}</span>
        </h2>
        <p className="text-sm text-body">
          {t("shownAs", { name: r.name ?? t("patient") })} ·{" "}
          {t("sent", { date: formatDateTime(r.submittedAt) })}
        </p>
      </div>
      <p className="max-w-[70ch] leading-6 break-words text-ink">{r.body}</p>
      {reported && r.reportCode && (
        <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm font-semibold text-ink">
          <Flag aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("report", { date: formatDateTime(r.reportedAt), code: t(`codes.${r.reportCode}`) })}
        </p>
      )}
      {r.reportState === "kept" && <p className="text-sm text-body">{t("reportKept")}</p>}
      {r.status !== "pending" && r.decidedAt && (
        <p className="text-sm text-body">
          {t("decided", {
            date: formatDateTime(r.decidedAt),
            name: r.decidedBy ?? t("someone"),
          })}
        </p>
      )}
      {r.status === "pending" && r.rejections > 0 && (
        <p className="text-sm text-body">{t("before", { count: r.rejections })}</p>
      )}
      {r.rejectReason && (
        <p className="text-sm break-words text-body">
          {t(r.status === "rejected" ? "reason" : "lastReason", { reason: r.rejectReason })}
        </p>
      )}
      {r.status !== "rejected" &&
        (r.ownRecord ? (
          <p className="text-sm font-semibold text-ink">{t("ownRecord")}</p>
        ) : (
          <ReviewDecisionButtons
            id={r.id}
            version={r.version}
            status={r.status}
            reported={reported}
            reasonMinChars={reasonMinChars}
            doctor={r.doctor.name || r.doctor.reference}
          />
        ))}
    </li>
  );
}

"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { DoctorReview } from "@acurexpress/db/directory";

const FIRST = 3;

/** DP4 (D1, D3): approved reviews: first name, month, "Verified visit" and the text. No stars and no score. */
export function DoctorReviews({ reviews }: { reviews: DoctorReview[] }) {
  const t = useTranslations("directory.doctor");
  const format = useFormatter();
  const [all, setAll] = useState(false);
  return (
    <>
      <p className="mt-0.5 text-[13px] leading-5 text-body md:text-sm">{t("reviewsNote")}</p>
      <ul id="reviews-list" className="mt-1 divide-y divide-line">
        {(all ? reviews : reviews.slice(0, FIRST)).map((r, i) => (
          <li key={i} className="py-3 md:py-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="text-sm leading-5 font-semibold break-words text-ink md:text-base">
                {r.name ?? t("reviewPatient")}
              </p>
              <span className="rounded-md border border-line bg-tint-blue-soft px-2 py-0.5 text-[13px] leading-4 text-body">
                {t("verifiedVisit")}
              </span>
              <p className="ml-auto text-[13px] leading-5 text-body md:text-sm">
                {/* Noon on the 1st in India: the same month in every time zone. */}
                <time dateTime={r.month}>
                  {format.dateTime(new Date(`${r.month}-01T12:00:00+05:30`), {
                    month: "short",
                    year: "numeric",
                    timeZone: "Asia/Kolkata",
                  })}
                </time>
              </p>
            </div>
            <p className="mt-1 max-w-[70ch] text-sm leading-[22px] break-words text-body md:text-base md:leading-7">
              {r.body}
            </p>
          </li>
        ))}
      </ul>
      {reviews.length > FIRST && (
        <button
          type="button"
          aria-expanded={all}
          aria-controls="reviews-list"
          onClick={() => setAll((v) => !v)}
          className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
        >
          {all ? t("reviewsFewer") : t("reviewsAll", { count: reviews.length })}
        </button>
      )}
    </>
  );
}

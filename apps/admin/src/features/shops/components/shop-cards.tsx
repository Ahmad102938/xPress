import {
  CircleCheck,
  CircleDashed,
  Clock,
  FileBadge,
  ListChecks,
  MapPin,
  Store,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { card } from "@/lib/ui";
import { formatDay, intervalsText } from "../format";
import type { ShopDetail } from "../schema";
import { LicenceActions } from "./licence-actions";
import { LicenceLabel } from "./shop-status";

function Field({
  label,
  value,
  wide = false,
}: {
  label: string;
  value: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <dt className="text-xs font-semibold text-body">{label}</dt>
      <dd className="mt-0.5 text-sm leading-relaxed break-words text-ink md:text-[15px]">
        {value}
      </dd>
    </div>
  );
}

function Card({
  id,
  icon: Icon,
  title,
  children,
}: {
  id: string;
  icon: typeof Store;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn(card, "scroll-mt-24 p-4 sm:p-6")}
    >
      <h2 id={`${id}-title`} className="flex items-center gap-2 text-lg font-bold">
        <Icon aria-hidden="true" className="size-5 text-brand-blue" />
        {title}
      </h2>
      <div className="mt-3 md:mt-4">{children}</div>
    </section>
  );
}

/**
 * Read-only cards of one shop record (docs/specs/shop-partner-p1.md §13.2): profile, address, hours,
 * licences and checklist. Staff never edit reviewed values here (D13).
 */
export async function ShopCards({
  detail,
  canDecide = false,
  reasonMinChars = 10,
}: {
  detail: ShopDetail;
  /** P3: licence Verify / Reject (the database checks again). */
  canDecide?: boolean;
  reasonMinChars?: number;
}) {
  const t = await getTranslations("shops.detail");
  const none = <span className="text-body italic">{t("notProvided")}</span>;
  const show = (value: string | null | undefined) => (value && value.trim() ? value : none);
  const a = detail.address;

  return (
    <div className="space-y-4 md:space-y-6">
      <Card id="profile" icon={Store} title={t("profileTitle")}>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 md:gap-4">
          <Field wide label={t("name")} value={show(detail.display_name)} />
          <Field wide label={t("description")} value={show(detail.description)} />
          <Field label={t("primaryPhone")} value={show(detail.primary_phone)} />
          <Field label={t("alternatePhone")} value={show(detail.alternate_phone)} />
          <Field label={t("email")} value={show(detail.business_email)} />
          <Field label={t("photo")} value={detail.logo ? t("photoYes") : t("photoNo")} />
          <Field
            label={t("gstin")}
            value={detail.gstin_last4 ? t("gstinMasked", { last4: detail.gstin_last4 }) : none}
          />
          <Field
            label={t("agreement")}
            value={
              detail.agreement
                ? t("agreementValue", {
                    version: detail.agreement.version,
                    date: formatDay(detail.agreement.signed_on),
                  })
                : none
            }
          />
        </dl>
      </Card>

      <Card id="address" icon={MapPin} title={t("addressTitle")}>
        <p className="text-[15px] leading-relaxed text-ink">
          {[a.address_line1, a.address_line2, a.landmark].filter(Boolean).join(", ") || none}
          <br />
          {[a.city, a.state_code, a.pincode].filter(Boolean).join(", ")}
        </p>
      </Card>

      <Card id="hours" icon={Clock} title={t("hoursTitle")}>
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-ink">
          {detail.open_now.is_open ? (
            <CircleCheck aria-hidden="true" className="size-4 text-green-ink" />
          ) : (
            <CircleDashed aria-hidden="true" className="size-4 text-body" />
          )}
          {detail.open_now.is_open ? t("openNow") : t("closedNow")}
        </p>
        {detail.closure && (
          <p className="mt-2 rounded-lg bg-tint-cream p-3 text-sm text-ink">
            {detail.closure.ends_on
              ? t("closureUntil", {
                  from: formatDay(detail.closure.starts_on),
                  to: formatDay(detail.closure.ends_on),
                })
              : t("closure", { from: formatDay(detail.closure.starts_on) })}
            {detail.closure.note ? ` · ${detail.closure.note}` : ""}
          </p>
        )}
        {detail.week ? (
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
            {(["1", "2", "3", "4", "5", "6", "7"] as const).map((day) => {
              const intervals = detail.week?.[day] ?? [];
              return (
                <div key={day} className="contents">
                  <dt className="font-semibold text-body">{t(`days.${day}`)}</dt>
                  <dd className="text-ink tabular-nums">
                    {intervals.length > 0 ? intervalsText(intervals) : t("closedDay")}
                  </dd>
                </div>
              );
            })}
          </dl>
        ) : (
          <p className="mt-3 text-sm text-body">{t("noHours")}</p>
        )}
        {detail.special_days.length > 0 && (
          <>
            <h3 className="mt-3 text-sm font-bold text-ink md:mt-4">{t("specialDays")}</h3>
            <ul className="mt-1.5 space-y-1 text-sm text-ink">
              {detail.special_days.map((day) => (
                <li key={day.id}>
                  {day.closed
                    ? t("specialClosed", { date: formatDay(day.on_date), label: day.label })
                    : t("specialOpen", {
                        date: formatDay(day.on_date),
                        label: day.label,
                        hours: intervalsText(day.intervals),
                      })}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card id="licences" icon={FileBadge} title={t("licencesTitle")}>
        <ul className="divide-y divide-line">
          {detail.licences.map((licence) => (
            <li key={licence.kind} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-ink">{t(`licenceKind.${licence.kind}`)}</p>
                <LicenceLabel status={licence.status} />
                <span className="text-xs text-body">
                  {licence.has_file ? t("fileYes") : t("fileNo")}
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2.5 md:gap-3 xl:grid-cols-3">
                <Field label={t("licenceNumber")} value={show(licence.number)} />
                <Field label={t("licenceAuthority")} value={show(licence.issuing_authority)} />
                <Field label={t("licenceIssued")} value={formatDay(licence.issued_on) || none} />
                <Field
                  label={t("licenceExpires")}
                  value={licence.expires_on ? formatDay(licence.expires_on) : t("noExpiry")}
                />
                <Field
                  label={t("licenceVerified")}
                  value={formatDay(licence.last_verified_on) || none}
                />
              </dl>
              <LicenceActions
                shopId={detail.id}
                licence={licence}
                canDecide={canDecide}
                reasonMinChars={reasonMinChars}
              />
            </li>
          ))}
        </ul>
      </Card>

      <Card id="checklist" icon={ListChecks} title={t("checklistTitle")}>
        <ul className="space-y-2">
          {detail.checklist.map((step) => (
            <li key={step.key} className="flex flex-wrap items-center gap-2 text-sm">
              {step.done ? (
                <CircleCheck aria-hidden="true" className="size-4 text-green-ink" />
              ) : (
                <CircleDashed aria-hidden="true" className="size-4 text-body" />
              )}
              <span className="font-semibold text-ink">
                {t.has(`step.${step.key}` as never) ? t(`step.${step.key}` as never) : step.key}
              </span>
              <span className="text-body">· {step.done ? t("stepDone") : t("stepTodo")}</span>
              {!step.required && (
                <span className="rounded-full bg-page px-2 py-0.5 text-xs font-semibold text-body">
                  {t("stepOptional")}
                </span>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

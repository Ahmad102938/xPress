import { Briefcase, Building, ClipboardList, IdCard, MapPin, Phone, Sparkles } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { card } from "@/lib/ui";
import type { ApplicationDetail } from "../schema";
import { TaxIdsReveal } from "./tax-ids-reveal";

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

function Group({
  icon: Icon,
  title,
  children,
  className,
}: {
  icon: typeof Briefcase;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("min-w-0", className)}>
      <h3 className="flex items-center gap-2 text-sm font-bold tracking-wide text-deep-blue uppercase">
        <Icon aria-hidden="true" className="size-4" />
        {title}
      </h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/**
 * Overview tab (spec §9.2, §9.5): the application in readable groups. One panel with dividers
 * instead of many cards, two columns from xl.
 */
export async function SectionCards({ detail }: { detail: ApplicationDetail }) {
  const t = await getTranslations("review");
  const a = detail.application;
  const none = t("detail.notProvided");
  const show = (value: string | null) =>
    value && value.trim() ? value : <span className="text-body italic">{none}</span>;
  const details = Object.entries(a.type_details ?? {});
  const enumLabel = (key: string, value: unknown): string => {
    if (typeof value === "boolean") return value ? t("enums.yes") : t("enums.no");
    if (key === "shop_kind" || key === "consult_mode") {
      const path = `enums.${key}.${String(value)}`;
      return t.has(path as never) ? t(path as never) : String(value);
    }
    if (Array.isArray(value)) return value.map(String).join(", ");
    return value === null || value === undefined || value === "" ? none : String(value);
  };
  const fieldLabel = (key: string) =>
    t.has(`typeDetails.${key}` as never) ? t(`typeDetails.${key}` as never) : key;
  const address = [a.address_line1, a.address_line2, a.landmark].filter(Boolean).join(", ");
  const capabilities = a.requested_capabilities ?? [];

  return (
    <div className={cn(card, "divide-y divide-line")}>
      <div className="grid gap-5 p-4 sm:p-6 md:gap-8 xl:grid-cols-2">
        <Group icon={Briefcase} title={t("detail.sections.business")}>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 md:gap-4">
            <Field wide label={t("detail.fields.business_name")} value={show(a.business_name)} />
            <Field wide label={t("detail.fields.description")} value={show(a.description)} />
            <Field wide label={t("detail.fields.website")} value={show(a.website)} />
          </dl>
        </Group>
        <Group icon={Phone} title={t("detail.sections.contact")}>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 md:gap-4">
            <Field label={t("detail.fields.contact_name")} value={show(a.contact_name)} />
            <Field
              label={t("detail.fields.contact_designation")}
              value={show(a.contact_designation)}
            />
            <Field label={t("detail.fields.business_mobile")} value={show(a.business_mobile)} />
            <Field label={t("detail.fields.business_email")} value={show(a.business_email)} />
          </dl>
        </Group>
      </div>
      <div className="grid gap-5 p-4 sm:p-6 md:gap-8 xl:grid-cols-2">
        <Group icon={MapPin} title={t("detail.sections.address")}>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 md:gap-4">
            <div className="col-span-2 min-w-0">
              <dt className="text-xs font-semibold text-body">{t("detail.fields.address")}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed text-ink md:text-[15px]">
                {show(address || null)}
              </dd>
            </div>
            <Field label={t("detail.fields.city")} value={show(a.city)} />
            <Field label={t("detail.fields.state_code")} value={show(a.state_code)} />
            <Field label={t("detail.fields.pincode")} value={show(a.pincode)} />
          </dl>
        </Group>
        <Group icon={IdCard} title={t("detail.sections.taxIds")}>
          <TaxIdsReveal applicationId={a.id} panLast4={a.pan_last4} gstinLast4={a.gstin_last4} />
        </Group>
      </div>
      <div className="grid gap-5 p-4 sm:p-6 md:gap-8 xl:grid-cols-2">
        <Group icon={ClipboardList} title={t("detail.sections.typeDetails")}>
          {details.length === 0 ? (
            <p className="text-body italic">{none}</p>
          ) : (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 md:gap-4">
              {details.map(([key, value]) => (
                <Field key={key} label={fieldLabel(key)} value={enumLabel(key, value)} />
              ))}
            </dl>
          )}
        </Group>
        <Group icon={Sparkles} title={t("detail.sections.capabilities")}>
          {capabilities.length === 0 ? (
            <p className="text-body italic">{t("detail.none")}</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {capabilities.map((cap) => (
                <li
                  key={cap}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-tint-blue-soft px-3 py-1 text-sm font-semibold text-ink"
                >
                  <Building aria-hidden="true" className="size-3.5 text-brand-blue" />
                  {t.has(`capabilities.${cap}` as never) ? t(`capabilities.${cap}` as never) : cap}
                </li>
              ))}
            </ul>
          )}
        </Group>
      </div>
    </div>
  );
}

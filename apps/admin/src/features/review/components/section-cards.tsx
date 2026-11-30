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
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <dt className="text-xs font-semibold tracking-wide text-body uppercase">{label}</dt>
      <dd className="mt-0.5 break-words text-ink">{value}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={cn(card, "p-5 sm:p-6")}>
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

/** Business, contact, address, PAN/GSTIN, type details and capabilities (spec §9.2, §9.5). */
export async function SectionCards({ detail }: { detail: ApplicationDetail }) {
  const t = await getTranslations("review");
  const a = detail.application;
  const none = t("detail.notProvided");
  const show = (value: string | null) =>
    value && value.trim() ? value : <span className="text-body">{none}</span>;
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

  return (
    <div className="space-y-6">
      <Section title={t("detail.sections.business")}>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t("detail.fields.business_name")} value={show(a.business_name)} />
          <Field label={t("detail.fields.website")} value={show(a.website)} />
          <Field wide label={t("detail.fields.description")} value={show(a.description)} />
        </dl>
      </Section>
      <Section title={t("detail.sections.contact")}>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t("detail.fields.contact_name")} value={show(a.contact_name)} />
          <Field
            label={t("detail.fields.contact_designation")}
            value={show(a.contact_designation)}
          />
          <Field label={t("detail.fields.business_mobile")} value={show(a.business_mobile)} />
          <Field label={t("detail.fields.business_email")} value={show(a.business_email)} />
        </dl>
      </Section>
      <Section title={t("detail.sections.address")}>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field wide label={t("detail.fields.address")} value={show(address || null)} />
          <Field label={t("detail.fields.city")} value={show(a.city)} />
          <Field label={t("detail.fields.state_code")} value={show(a.state_code)} />
          <Field label={t("detail.fields.pincode")} value={show(a.pincode)} />
        </dl>
      </Section>
      <Section title={t("detail.sections.taxIds")}>
        <TaxIdsReveal applicationId={a.id} panLast4={a.pan_last4} gstinLast4={a.gstin_last4} />
      </Section>
      <Section title={t("detail.sections.typeDetails")}>
        {details.length === 0 ? (
          <p className="mt-3 text-body">{none}</p>
        ) : (
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            {details.map(([key, value]) => (
              <Field key={key} label={fieldLabel(key)} value={enumLabel(key, value)} />
            ))}
          </dl>
        )}
      </Section>
      <Section title={t("detail.sections.capabilities")}>
        {(a.requested_capabilities ?? []).length === 0 ? (
          <p className="mt-3 text-body">{t("detail.none")}</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {(a.requested_capabilities ?? []).map((cap) => (
              <li
                key={cap}
                className="rounded-full border border-line bg-tint-blue-soft px-3 py-1 text-sm font-semibold text-ink"
              >
                {t.has(`capabilities.${cap}` as never) ? t(`capabilities.${cap}` as never) : cap}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

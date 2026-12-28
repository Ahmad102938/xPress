"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  DESCRIPTION_MIN,
  partnerFieldId,
  DESCRIPTION_MAX,
  INDIAN_STATE_CODES,
  gstinMatchesPan,
  gstinSchema,
  type PartnerSectionKey,
  type PartnerType,
} from "@acurexpress/core";
import { Button, useFeedback } from "@acurexpress/ui";
import type { OnboardingResult } from "../actions";
import { Field, SectionRow, inputClass } from "./field";
import { useSectionSaver } from "./use-section-saver";
import { useRouter } from "@/i18n/navigation";

/** The non-sensitive application columns the form needs (PARTNER_APPLICATION_COLUMNS subset). */
export interface ApplicationView {
  id: string;
  partner_type: PartnerType;
  business_name: string | null;
  description: string | null;
  website: string | null;
  contact_name: string | null;
  contact_designation: string | null;
  business_mobile: string | null;
  business_email: string | null;
  pan_last4: string | null;
  gstin_last4: string | null;
  address_line1: string | null;
  address_line2: string | null;
  landmark: string | null;
  city: string | null;
  state_code: string | null;
  pincode: string | null;
  /** L2: the map pin (shops and clinics); optional so older fixtures still type-check. */
  location_lat?: number | null;
  location_lng?: number | null;
  location_confirmed_at?: string | null;
  requested_capabilities: string[];
  type_details: Record<string, unknown>;
}

type Values = Record<string, unknown>;
type Errors = Record<string, string>;

/** Highlights from the latest review round: section key -> reviewer note. */
export type SectionNotes = Partial<Record<PartnerSectionKey, string>>;

export function RegistrationForm({
  application,
  notes,
  medicineSales,
}: {
  application: ApplicationView;
  notes: SectionNotes;
  medicineSales: boolean;
}) {
  const t = useTranslations("onboarding");
  const tField = useTranslations("fieldErrors");
  const tErrors = useTranslations("errors");
  const saver = useSectionSaver(application.id, application.partner_type);
  const [values, setValues] = useState<Record<PartnerSectionKey, Values>>(() =>
    initialValues(application),
  );
  const [errors, setErrors] = useState<Record<PartnerSectionKey, Errors>>({
    business: {},
    gstin: {},
    pan: {},
    address: {},
    contact: {},
    type_details: {},
  });
  const [descriptionTouched, setDescriptionTouched] = useState(false);
  const feedback = useFeedback();
  const router = useRouter();

  const message = (issue: string | undefined) =>
    issue && tField.has(issue as Parameters<typeof tField>[0])
      ? tField(issue as Parameters<typeof tField>[0])
      : tField("generic");

  const handle = (section: PartnerSectionKey) => (result: OnboardingResult) => {
    if (result.ok) return setErrors((e) => ({ ...e, [section]: {} }));
    if (result.error === "invalid_field") {
      const field = result.field ?? section;
      return setErrors((e) => ({ ...e, [section]: { [field]: message(result.issue) } }));
    }
    // Not a field problem (network, session, rate limit): a toast with Retry, never a silent failure.
    const key = result.error as Parameters<typeof tErrors>[0];
    feedback.toast({
      variant: "error",
      title: tErrors("saveFailedTitle"),
      description: tErrors.has(key) ? tErrors(key) : tErrors("unavailable"),
      action: { label: tErrors("retry"), onAction: () => void saveAll() },
      details: { code: result.error },
    });
  };

  const set = (section: PartnerSectionKey, key: string, value: unknown) => {
    setValues((v) => ({ ...v, [section]: { ...v[section], [key]: value } }));
    setErrors((e) => ({ ...e, [section]: { ...e[section], [key]: "" } }));
    saver.markDirty(section);
  };
  // Once on load: save the clinic owner default for drafts created before it existed, and jump to a
  // field linked from the review page (#field-<section>-<key>).
  const ownerDefaulted = useRef(
    application.partner_type === "clinic" &&
      (application.type_details as Values).applicant_is_owner === undefined,
  );
  useEffect(() => {
    if (ownerDefaulted.current) {
      ownerDefaulted.current = false;
      void saver
        .saveNow("type_details", payload("type_details", values))
        .then(handle("type_details"));
    }
    const target = window.location.hash.slice(1);
    if (target.startsWith("field-")) {
      const field = document.getElementById(target);
      field?.scrollIntoView({ block: "center" });
      field?.focus({ preventScroll: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on load by design
  }, []);

  const setDetail = (key: string, value: unknown) =>
    set("type_details", "type_details", {
      ...(values.type_details.type_details as Values),
      [key]: value,
    });

  const leave = (section: PartnerSectionKey) => () => {
    if (saver.dirty.has(section))
      saver.saveSoon(section, payload(section, values), handle(section));
  };

  async function saveAll(): Promise<boolean> {
    let ok = true;
    for (const section of saver.dirty) {
      const result = await saver.saveNow(section, payload(section, values));
      handle(section)(result);
      if (!result.ok) ok = false;
    }
    return ok;
  }

  const text = (
    section: PartnerSectionKey,
    key: string,
    label: string,
    opts: {
      required?: boolean;
      hint?: string;
      type?: string;
      inputMode?: "numeric" | "email" | "tel";
      autoComplete?: string;
      maxLength?: number;
    } = {},
  ) => (
    <Field
      fieldId={partnerFieldId(section as "business", key)}
      label={label}
      required={opts.required}
      hint={opts.hint}
      error={errors[section][key] || null}
    >
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          type={opts.type ?? "text"}
          inputMode={opts.inputMode}
          autoComplete={opts.autoComplete}
          maxLength={opts.maxLength}
          aria-describedby={describedBy || undefined}
          aria-invalid={invalid}
          aria-required={opts.required}
          className={inputClass}
          value={String(values[section][key] ?? "")}
          onChange={(event) => set(section, key, event.target.value)}
        />
      )}
    </Field>
  );

  const detailText = (
    key: string,
    label: string,
    required = false,
    hint?: string,
    type = "text",
  ) => (
    <Field
      fieldId={partnerFieldId("type_details", key)}
      label={label}
      required={required}
      hint={hint}
      error={errors.type_details[key] || errors.type_details.type_details || null}
    >
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          type={type}
          aria-describedby={describedBy || undefined}
          aria-invalid={invalid}
          aria-required={required}
          className={inputClass}
          value={String((values.type_details.type_details as Values)[key] ?? "")}
          onChange={(event) =>
            setDetail(
              key,
              type === "number"
                ? event.target.value === ""
                  ? undefined
                  : Number(event.target.value)
                : event.target.value,
            )
          }
        />
      )}
    </Field>
  );

  const details = values.type_details.type_details as Values;
  const description = String(values.business.description ?? "");

  return (
    <form
      onSubmit={(event) => event.preventDefault()}
      className="rounded-3xl border border-line bg-panel px-4 shadow-[0_8px_30px_rgb(15_27_51/0.05)] sm:px-6 md:px-8"
      aria-describedby="required-note"
    >
      <p id="required-note" className="pt-3 text-sm text-body md:pt-4">
        {t("page.requiredNote")}
      </p>

      <SectionRow
        title={t("business.title")}
        help={t("business.help")}
        highlight={notes.business}
        onLeave={leave("business")}
      >
        {text("business", "business_name", t("business.name"), {
          required: true,
          maxLength: 120,
          autoComplete: "organization",
        })}
        {text("business", "website", t("business.website"), {
          hint: t("business.websiteHint"),
          type: "url",
        })}
        <Field
          fieldId={partnerFieldId("business", "description")}
          label={t("business.description")}
          required
          hint={t("business.descriptionHint")}
          error={
            errors.business.description ||
            (descriptionTouched && description.trim().length < DESCRIPTION_MIN
              ? t("business.descriptionTooShort", {
                  min: DESCRIPTION_MIN,
                  more: DESCRIPTION_MIN - description.trim().length,
                })
              : null)
          }
        >
          {({ id, describedBy, invalid }) => (
            <>
              <textarea
                id={id}
                rows={4}
                maxLength={DESCRIPTION_MAX}
                aria-describedby={`${describedBy} ${id}-count`.trim()}
                aria-invalid={invalid}
                aria-required
                className={`${inputClass} h-auto py-2`}
                value={description}
                onChange={(event) => set("business", "description", event.target.value)}
                onBlur={() => setDescriptionTouched(true)}
              />
              <p
                id={`${id}-count`}
                className="flex justify-between gap-2 text-sm text-body"
                aria-live="polite"
              >
                <span>{t("business.minimum", { min: DESCRIPTION_MIN })}</span>
                <span
                  className={
                    description.trim().length >= DESCRIPTION_MIN ? "text-green-ink" : undefined
                  }
                >
                  {t("business.counter", { count: description.length })}
                </span>
              </p>
            </>
          )}
        </Field>
        <p className="text-sm text-body">{t("business.logoNote")}</p>
      </SectionRow>

      <GstinSection
        values={values.gstin}
        savedLast4={application.gstin_last4}
        error={errors.gstin.gstin || null}
        highlight={notes.gstin}
        onChange={(v) => set("gstin", "gstin", v)}
        onLeave={leave("gstin")}
        pan={String(values.pan.pan ?? "")}
      />

      <SectionRow
        title={t("pan.title")}
        help={t("pan.help")}
        highlight={notes.pan}
        onLeave={leave("pan")}
      >
        <MaskedValue
          savedText={
            application.pan_last4 ? t("pan.saved", { last4: application.pan_last4 }) : null
          }
          changeLabel={t("pan.change")}
        >
          {text("pan", "pan", t("pan.label"), {
            required: true,
            hint: t("pan.hint"),
            maxLength: 10,
            autoComplete: "off",
          })}
        </MaskedValue>
      </SectionRow>

      <SectionRow
        title={t("address.title")}
        help={t("address.help")}
        highlight={notes.address}
        onLeave={leave("address")}
      >
        {text("address", "address_line1", t("address.line1"), {
          required: true,
          autoComplete: "address-line1",
        })}
        {text("address", "address_line2", t("address.line2"), { autoComplete: "address-line2" })}
        {text("address", "landmark", t("address.landmark"))}
        {/* Phones: city and PIN code share a row; the wide column keeps one field per row. */}
        <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-1 md:gap-4">
          {text("address", "city", t("address.city"), {
            required: true,
            autoComplete: "address-level2",
          })}
          {text("address", "pincode", t("address.pincode"), {
            required: true,
            inputMode: "numeric",
            maxLength: 6,
            autoComplete: "postal-code",
          })}
        </div>
        <StateSelect
          value={String(values.address.state_code ?? "")}
          error={errors.address.state_code || null}
          onChange={(v) => set("address", "state_code", v)}
        />
      </SectionRow>

      <SectionRow
        title={t("contact.title")}
        help={t("contact.help")}
        highlight={notes.contact}
        onLeave={leave("contact")}
      >
        {text("contact", "contact_name", t("contact.name"), {
          required: true,
          autoComplete: "name",
        })}
        {text("contact", "contact_designation", t("contact.designation"), {
          required: true,
          autoComplete: "organization-title",
        })}
        {text("contact", "business_mobile", t("contact.mobile"), {
          required: true,
          inputMode: "tel",
          type: "tel",
          hint: "+91",
          autoComplete: "tel-national",
        })}
        {text("contact", "business_email", t("contact.email"), {
          required: true,
          inputMode: "email",
          type: "email",
          autoComplete: "email",
        })}
      </SectionRow>

      <SectionRow
        title={t("details.title")}
        help={t("details.help")}
        highlight={notes.type_details}
        onLeave={leave("type_details")}
      >
        {application.partner_type === "shop" && (
          <>
            <Choice
              fieldId={partnerFieldId("type_details", "shop_kind")}
              label={t("details.shop_kind")}
              required
              value={String(details.shop_kind ?? "")}
              options={["medical_shop", "pharmacy", "both"].map((k) => ({
                value: k,
                label: t(`details.shopKinds.${k as "medical_shop"}`),
              }))}
              onChange={(v) => setDetail("shop_kind", v)}
            />
            {detailText("owner_name", t("details.owner_name"), true)}
            {detailText("drug_licence_number", t("details.drug_licence_number"), true)}
            {detailText(
              "drug_licence_issuing_authority",
              t("details.drug_licence_issuing_authority"),
              true,
            )}
            {detailText(
              "drug_licence_expiry",
              t("details.drug_licence_expiry"),
              true,
              undefined,
              "date",
            )}
            {detailText("pharmacist_name", t("details.pharmacist_name"), true)}
            {detailText(
              "pharmacist_registration_number",
              t("details.pharmacist_registration_number"),
              true,
            )}
            {medicineSales && (
              <Check
                label={t("details.online_orders")}
                hint={t("details.onlineOrdersHint")}
                checked={(values.type_details.requested_capabilities as string[]).includes(
                  "online_medicine_orders",
                )}
                onChange={(on) =>
                  set(
                    "type_details",
                    "requested_capabilities",
                    on ? ["online_medicine_orders"] : [],
                  )
                }
              />
            )}
          </>
        )}
        {application.partner_type === "clinic" && (
          <>
            {detailText(
              "clinic_registration_number",
              t("details.clinic_registration_number"),
              true,
            )}
            {detailText("owner_admin_name", t("details.owner_admin_name"), true)}
            <Check
              fieldId={partnerFieldId("type_details", "applicant_is_owner")}
              label={t("details.not_owner")}
              hint={t("details.notOwnerHint")}
              checked={details.applicant_is_owner === false}
              onChange={(on) => setDetail("applicant_is_owner", !on)}
            />
            <ListField
              label={t("details.specialities")}
              hint={t("details.specialitiesHint")}
              value={details.specialities}
              onChange={(v) => setDetail("specialities", v)}
            />
          </>
        )}
        {application.partner_type === "independent_doctor" && (
          <>
            {detailText("full_name", t("details.full_name"), true)}
            {detailText("qualifications", t("details.qualifications"), true)}
            {detailText("speciality", t("details.speciality"), true)}
            {detailText(
              "medical_registration_number",
              t("details.medical_registration_number"),
              true,
            )}
            {detailText("state_medical_council", t("details.state_medical_council"), true)}
            {detailText(
              "years_experience",
              t("details.years_experience"),
              false,
              undefined,
              "number",
            )}
            <Choice
              label={t("details.consult_mode")}
              value={String(details.consult_mode ?? "")}
              options={["online", "at_clinic", "both"].map((k) => ({
                value: k,
                label: t(`details.consultModes.${k as "online"}`),
              }))}
              onChange={(v) => setDetail("consult_mode", v)}
            />
            <ListField
              label={t("details.languages")}
              hint={t("details.languagesHint")}
              value={details.languages}
              onChange={(v) => setDetail("languages", v)}
            />
          </>
        )}
      </SectionRow>

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-3 rounded-b-3xl border-t border-line bg-panel/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgb(15_27_51/0.06)] backdrop-blur sm:-mx-6 sm:px-6 md:-mx-8 md:px-8">
        <p className="text-sm text-body" aria-live="polite">
          {saver.saving
            ? t("footer.saving")
            : saver.dirty.size > 0
              ? t("footer.unsaved")
              : t("footer.saved")}
        </p>
        <div className="flex gap-3">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => void saveAll()}
          >
            {t("footer.saveDraft")}
          </Button>
          <Button
            type="button"
            className="min-h-11"
            onClick={async () => {
              if (await saveAll()) router.push("/onboarding/documents");
            }}
          >
            {t("footer.continue")}
          </Button>
        </div>
      </div>
    </form>
  );
}

function initialValues(a: ApplicationView): Record<PartnerSectionKey, Values> {
  return {
    business: {
      business_name: a.business_name ?? "",
      description: a.description ?? "",
      website: a.website ?? "",
    },
    gstin: { gstin: "" },
    pan: { pan: "" },
    address: {
      address_line1: a.address_line1 ?? "",
      address_line2: a.address_line2 ?? "",
      landmark: a.landmark ?? "",
      city: a.city ?? "",
      state_code: a.state_code ?? "",
      pincode: a.pincode ?? "",
    },
    contact: {
      contact_name: a.contact_name ?? "",
      contact_designation: a.contact_designation ?? "",
      business_mobile: a.business_mobile?.replace(/^\+91/, "") ?? "",
      business_email: a.business_email ?? "",
    },
    type_details: {
      // Clinics: leaving "I am not the owner" unticked means the applicant IS the owner. Without this
      // default the required answer stayed empty and submit failed with a vague "Business details".
      type_details:
        a.partner_type === "clinic" && (a.type_details as Values).applicant_is_owner === undefined
          ? { ...a.type_details, applicant_is_owner: true }
          : { ...a.type_details },
      requested_capabilities: [...a.requested_capabilities],
    },
  };
}

/** What one section sends; empty optional strings become null. */
function payload(section: PartnerSectionKey, all: Record<PartnerSectionKey, Values>): Values {
  const v = all[section];
  const blankToNull = (x: unknown) => (typeof x === "string" && x.trim() === "" ? null : x);
  if (section === "business") return { ...v, website: blankToNull(v.website) };
  if (section === "address")
    return { ...v, address_line2: blankToNull(v.address_line2), landmark: blankToNull(v.landmark) };
  if (section === "type_details") {
    const cleaned = Object.fromEntries(
      Object.entries(v.type_details as Values).filter(
        ([, x]) => x !== "" && x !== undefined && x !== null,
      ),
    );
    return { type_details: cleaned, requested_capabilities: v.requested_capabilities };
  }
  return v;
}

function MaskedValue({
  savedText,
  changeLabel,
  children,
}: {
  savedText: string | null;
  changeLabel: string;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(savedText === null);
  if (editing) return <>{children}</>;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-tint-blue-soft p-3">
      <span className="font-mono text-ink">{savedText}</span>
      <Button type="button" variant="outline" className="min-h-11" onClick={() => setEditing(true)}>
        {changeLabel}
      </Button>
    </div>
  );
}

function GstinSection({
  values,
  savedLast4,
  error,
  highlight,
  onChange,
  onLeave,
  pan,
}: {
  values: Values;
  savedLast4: string | null;
  error: string | null;
  highlight?: string;
  onChange: (v: string) => void;
  onLeave: () => void;
  pan: string;
}) {
  const t = useTranslations("onboarding.gstin");
  const tField = useTranslations("fieldErrors");
  const [check, setCheck] = useState<string | null>(null);
  const value = String(values.gstin ?? "");
  return (
    <SectionRow title={t("title")} help={t("help")} highlight={highlight} onLeave={onLeave}>
      <MaskedValue
        savedText={savedLast4 ? t("saved", { last4: savedLast4 }) : null}
        changeLabel={t("change")}
      >
        <Field
          label={`${t("label")} (${t("optional")})`}
          hint={t("caption")}
          error={error ?? (check && check !== "ok" ? check : null)}
        >
          {({ id, describedBy, invalid }) => (
            <div className="flex gap-2">
              <input
                id={id}
                maxLength={15}
                autoComplete="off"
                aria-describedby={describedBy || undefined}
                aria-invalid={invalid}
                className={inputClass}
                value={value}
                onChange={(event) => {
                  setCheck(null);
                  onChange(event.target.value.toUpperCase());
                }}
              />
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0"
                onClick={() => {
                  const r = gstinSchema.safeParse(value);
                  if (!r.success)
                    return setCheck(
                      tField(
                        r.error.issues[0]?.message === "invalid_gstin_checksum"
                          ? "invalid_gstin_checksum"
                          : "invalid_gstin",
                      ),
                    );
                  if (pan && !gstinMatchesPan(r.data, pan.toUpperCase()))
                    return setCheck(tField("gstin_pan_mismatch"));
                  setCheck("ok");
                }}
              >
                {t("check")}
              </Button>
            </div>
          )}
        </Field>
        {check === "ok" && (
          <p className="text-sm text-green-ink" role="status">
            {t("valid")}
          </p>
        )}
      </MaskedValue>
    </SectionRow>
  );
}

function StateSelect({
  value,
  error,
  onChange,
}: {
  value: string;
  error: string | null;
  onChange: (v: string) => void;
}) {
  const t = useTranslations("onboarding.address");
  const tStates = useTranslations("states");
  return (
    <Field
      fieldId={partnerFieldId("address", "state_code")}
      label={t("state")}
      required
      error={error}
    >
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          aria-describedby={describedBy || undefined}
          aria-invalid={invalid}
          aria-required
          className={inputClass}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{t("selectState")}</option>
          {INDIAN_STATE_CODES.map((code) => (
            <option key={code} value={code}>
              {tStates(code)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function Choice({
  fieldId,
  label,
  required,
  value,
  options,
  onChange,
}: {
  fieldId?: string;
  label: string;
  required?: boolean;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-ink">
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-error">
            *
          </span>
        )}
      </legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((option, i) => (
          <label
            key={option.value}
            className="flex min-h-12 items-center gap-2.5 rounded-xl border border-line bg-panel px-4 font-semibold text-ink has-[:checked]:border-brand-blue has-[:checked]:bg-tint-blue has-[:checked]:text-deep-blue has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-blue"
          >
            <input
              id={i === 0 ? fieldId : undefined}
              type="radio"
              name={label}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="size-5"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Check({
  fieldId,
  label,
  hint,
  checked,
  onChange,
}: {
  fieldId?: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-start gap-3">
      <input
        id={fieldId}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 size-5"
      />
      <span>
        <span className="font-semibold text-ink">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function ListField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: unknown;
  onChange: (v: string[] | undefined) => void;
}) {
  const [textValue, setText] = useState(Array.isArray(value) ? value.join(", ") : "");
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => (
        <input
          id={id}
          aria-describedby={describedBy || undefined}
          className={inputClass}
          value={textValue}
          onChange={(event) => {
            setText(event.target.value);
            const items = event.target.value
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            onChange(items.length ? items : undefined);
          }}
        />
      )}
    </Field>
  );
}

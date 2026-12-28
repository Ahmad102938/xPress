"use client";

import { Accessibility, Building2, ClipboardList, Lock, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { ClinicProfileVM } from "@/portal/data";
import {
  Field,
  inputClass,
  LockedField,
  RequestChangeButton,
} from "@/features/portal-shell/ui/fields";
import { FilePickerDrop } from "@/features/portal-shell/ui/file-picker";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";
import { ProgressRing } from "@/features/portal-shell/ui/setup-checklist";
import { Status } from "@/features/portal-shell/ui/status";
import { VerificationBadge } from "@/features/portal-shell/ui/verification-badge";
import { DESCRIPTION_MAX, MapPlaceholder, ProfileSection } from "@/features/shop/profile-form";
import { isValidEmail, isValidPhone } from "@/features/shop/validation";

const FACILITIES = [
  "wheelchair",
  "ramp",
  "accessible_toilet",
  "waiting_area",
  "drinking_water",
  "parking",
  "sign_language",
] as const;
type Values = Pick<
  ClinicProfileVM,
  "name" | "description" | "phone" | "email" | "facilities" | "facilitiesNote" | "instructions"
>;

export function ClinicProfileForm({ vm, reference }: { vm: ClinicProfileVM; reference: string }) {
  const t = useTranslations("portal.clinic.profile");
  const tShop = useTranslations("portal.shop.profile");
  const tUi = useTranslations("portal.ui");
  const validate = (v: Values): FormError[] => {
    const out: FormError[] = [];
    if (!v.name.trim()) out.push({ field: "name", message: t("nameRequired") });
    if (v.description.length > DESCRIPTION_MAX)
      out.push({ field: "description", message: tShop("descriptionTooLong") });
    if (!isValidPhone(v.phone)) out.push({ field: "phone", message: tShop("phoneInvalid") });
    if (v.email.trim() && !isValidEmail(v.email))
      out.push({ field: "email", message: tShop("emailInvalid") });
    return out;
  };
  const form = usePortalForm<Values>(
    {
      name: vm.name,
      description: vm.description,
      phone: vm.phone,
      email: vm.email,
      facilities: vm.facilities,
      facilitiesNote: vm.facilitiesNote,
      instructions: vm.instructions,
    },
    validate,
  );
  const v = form.values;
  return (
    <PortalForm id="clinic-profile" form={form}>
      <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-12">
        <div className="grid content-start gap-3.5 md:gap-5 lg:col-span-8">
          <ProfileSection
            id="basic"
            letter="A"
            title={t("sections.basic")}
            icon={Building2}
            defaultOpen
          >
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5">
              <LockedField label={tShop("reference")} value={reference} />
              <div>
                <p className="mb-1.5 text-sm font-semibold text-ink">{t("status")}</p>
                <div className="flex min-h-11 flex-wrap items-center gap-2">
                  <Status kind="clinicStatus" value={vm.status} size="md" />
                  <VerificationBadge level="registered_partner" />
                </div>
              </div>
            </div>
            <Field label={t("name")} required error={form.errorFor("name")}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  className={inputClass}
                  value={v.name}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  aria-required="true"
                  onChange={(e) => form.update({ name: e.target.value })}
                />
              )}
            </Field>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-ink">{t("photo")}</p>
              <FilePickerDrop
                label={t("photo")}
                hint={tShop("photoHint")}
                accept="image/jpeg,image/png"
              />
            </div>
            <Field
              label={t("description")}
              hint={tShop("descriptionHint")}
              error={form.errorFor("description")}
              counter={tUi("characters", { count: v.description.length, max: DESCRIPTION_MAX })}
            >
              {({ id, describedBy, invalid }) => (
                <textarea
                  id={id}
                  rows={4}
                  className={cn(inputClass, "py-3")}
                  value={v.description}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => form.update({ description: e.target.value })}
                />
              )}
            </Field>
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5">
              <Field label={t("phone")} required error={form.errorFor("phone")}>
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="tel"
                    inputMode="tel"
                    className={inputClass}
                    value={v.phone}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    aria-required="true"
                    onChange={(e) => form.update({ phone: e.target.value })}
                  />
                )}
              </Field>
              <Field
                label={t("email")}
                optionalLabel={tUi("optional")}
                error={form.errorFor("email")}
              >
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="email"
                    inputMode="email"
                    className={inputClass}
                    value={v.email}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => form.update({ email: e.target.value })}
                  />
                )}
              </Field>
            </div>
          </ProfileSection>

          <ProfileSection
            id="address"
            letter="B"
            title={t("sections.address")}
            icon={MapPin}
            badge={<Lock aria-label={tUi("locked")} className="size-4 text-body" />}
            defaultOpen={false}
          >
            <p className="flex items-start gap-2 rounded-xl bg-warning-bg p-3 text-sm text-[#7c3d06]">
              <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {tShop("addressNote")}
            </p>
            <LockedField label={tShop("street")} value={vm.address.street} />
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5 lg:grid-cols-4">
              <LockedField label={tShop("locality")} value={vm.address.locality} />
              <LockedField label={tShop("city")} value={vm.address.city} />
              <LockedField label={tShop("state")} value={vm.address.state} />
              <LockedField label={tShop("pincode")} value={vm.address.pincode} />
            </div>
            <MapPlaceholder label={tShop("mapPlaceholder")} />
            <div>
              <RequestChangeButton label={tShop("requestAddressChange")} />
            </div>
          </ProfileSection>

          <ProfileSection
            id="facilities"
            letter="C"
            title={t("sections.facilities")}
            icon={Accessibility}
            defaultOpen={false}
          >
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">
                {t("facilitiesLegend")}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {FACILITIES.map((key) => (
                  <label
                    key={key}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line px-3 hover:bg-page"
                  >
                    <input
                      type="checkbox"
                      className="size-5 accent-brand-blue"
                      checked={v.facilities.includes(key)}
                      onChange={(e) =>
                        form.update({
                          facilities: e.target.checked
                            ? [...v.facilities, key]
                            : v.facilities.filter((x) => x !== key),
                        })
                      }
                    />
                    <span className="text-ink">{t(`facilities.${key}`)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label={t("facilitiesNote")} optionalLabel={tUi("optional")}>
              {({ id }) => (
                <textarea
                  id={id}
                  rows={2}
                  maxLength={200}
                  className={cn(inputClass, "py-3")}
                  value={v.facilitiesNote}
                  onChange={(e) => form.update({ facilitiesNote: e.target.value })}
                />
              )}
            </Field>
          </ProfileSection>

          <ProfileSection
            id="instructions"
            letter="D"
            title={t("sections.instructions")}
            icon={ClipboardList}
            defaultOpen={false}
          >
            <Field label={t("instructions")} hint={t("instructionsHint")}>
              {({ id, describedBy }) => (
                <textarea
                  id={id}
                  rows={3}
                  maxLength={300}
                  className={cn(inputClass, "py-3")}
                  value={v.instructions}
                  aria-describedby={describedBy}
                  onChange={(e) => form.update({ instructions: e.target.value })}
                />
              )}
            </Field>
          </ProfileSection>
        </div>

        <aside className="grid content-start gap-3.5 md:gap-5 lg:sticky lg:top-20 lg:col-span-4 lg:self-start">
          <section aria-labelledby="preview-title" className="panel bg-panel p-4 md:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="preview-title"
                className="text-xs font-bold tracking-wide text-body uppercase"
              >
                {tShop("previewTitle")}
              </h2>
              <span className="rounded-full bg-tint-blue px-2 py-0.5 text-xs font-semibold text-deep-blue">
                {tShop("previewBadge")}
              </span>
            </div>
            <div className="mt-3 rounded-xl border border-line p-4">
              <p className="text-base font-semibold break-words text-ink">{v.name || "—"}</p>
              <p className="mt-0.5 flex items-center gap-1 text-sm text-body">
                <MapPin aria-hidden="true" className="size-4" />
                {vm.address.locality}, {vm.address.city}
              </p>
              <div className="mt-2">
                <VerificationBadge level="registered_partner" />
              </div>
              {v.description && (
                <p className="mt-3 line-clamp-3 text-sm text-body">{v.description}</p>
              )}
              {v.facilities.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {v.facilities.map((key) => (
                    <li
                      key={key}
                      className="rounded-full bg-page px-2 py-0.5 text-xs font-medium text-body ring-1 ring-line"
                    >
                      {t(`facilities.${key as (typeof FACILITIES)[number]}`)}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3">
                <MapPlaceholder label={tShop("mapPlaceholder")} compact />
              </div>
            </div>
          </section>
          <section
            aria-labelledby="completeness-title"
            className="panel flex items-center gap-4 bg-panel p-4 md:p-5"
          >
            <ProgressRing
              value={vm.completeness}
              label={`${tShop("completeness")}: ${vm.completeness}%`}
            />
            <div>
              <h2 id="completeness-title" className="font-bold text-ink">
                {tShop("completeness")}
              </h2>
              <p className="text-sm text-body">{tShop("completenessBody")}</p>
            </div>
          </section>
        </aside>
      </div>
    </PortalForm>
  );
}

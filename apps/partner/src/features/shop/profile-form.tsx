"use client";

import { useEffect, useRef } from "react";
import {
  BadgeCheck,
  BriefcaseMedical,
  ChevronDown,
  Clock,
  FileBadge,
  Lock,
  MapPin,
  Navigation,
  Package,
  Phone,
  Store,
  type LucideIcon,
} from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { LogoImage } from "./logo-image";
import type { ShopProfileVM } from "@/portal/data";
import { useNotConnected } from "@/features/portal-shell/not-connected";
import * as f from "@/features/portal-shell/format";
import { ToggleCard, RadioCards } from "@/features/portal-shell/ui/choice-cards";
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
import { SoonPill } from "@/features/portal-shell/ui/soon";
import { updateShopDetails } from "./actions";
import { ChangeControl } from "./change-control";
import { normalisePhone } from "./change-request-panel";
import { isValidEmail, isValidPhone } from "./validation";

type Values = Pick<
  ShopProfileVM,
  "name" | "description" | "primaryPhone" | "alternatePhone" | "email" | "services" | "stockMode"
>;

export const DESCRIPTION_MAX = 300;

/**
 * A collapsible profile section (native <details>): every section is open on desktop; on phones only
 * the first starts open, like the reference.
 */
export function ProfileSection({
  id,
  letter,
  title,
  icon: Icon,
  badge,
  defaultOpen,
  children,
}: {
  id: string;
  letter: string;
  title: string;
  icon: LucideIcon;
  badge?: React.ReactNode;
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Phones start with only the first section open (DOM toggle, no state; desktop keeps all open).
    if (!defaultOpen && ref.current && window.matchMedia?.("(max-width: 767px)").matches)
      ref.current.open = false;
  }, [defaultOpen]);
  return (
    <details ref={ref} id={id} open className="panel group scroll-mt-24 bg-panel">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-2.5 focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none sm:px-5 sm:px-6 [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden="true"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
        >
          <Icon className="size-5" />
        </span>
        <h2 className="min-w-0 flex-1 text-base font-semibold text-ink">
          <span className="mr-1 hidden text-body sm:inline">{letter}.</span>
          {title}
        </h2>
        {badge}
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 text-body transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="grid gap-3.5 px-4 pb-3.5 sm:px-5 md:gap-5 md:pb-5">{children}</div>
    </details>
  );
}

export function ShopProfileForm({
  vm,
  reference,
  servicesHref,
}: {
  vm: ShopProfileVM;
  reference: string;
  servicesHref: string;
}) {
  const t = useTranslations("portal.shop.profile");
  const tSvc = useTranslations("portal.shop.services");
  const tUi = useTranslations("portal.ui");
  const format = useFormatter();
  const notConnected = useNotConnected();
  const validate = (v: Values): FormError[] => {
    const out: FormError[] = [];
    if (!v.name.trim()) out.push({ field: "name", message: t("nameRequired") });
    if (v.description.length > DESCRIPTION_MAX)
      out.push({ field: "description", message: t("descriptionTooLong") });
    if (!isValidPhone(v.primaryPhone))
      out.push({ field: "primaryPhone", message: t("phoneInvalid") });
    if (v.alternatePhone.trim() && !isValidPhone(v.alternatePhone))
      out.push({ field: "alternatePhone", message: t("phoneInvalid") });
    if (v.email.trim() && !isValidEmail(v.email))
      out.push({ field: "email", message: t("emailInvalid") });
    return out;
  };
  const form = usePortalForm<Values>(
    {
      name: vm.name,
      description: vm.description,
      primaryPhone: vm.primaryPhone,
      alternatePhone: vm.alternatePhone,
      email: vm.email,
      services: vm.services,
      stockMode: vm.stockMode,
    },
    validate,
  );
  const v = form.values;
  return (
    <PortalForm id="shop-profile" form={form}>
      <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-12">
        <div className="grid content-start gap-3.5 md:gap-5 lg:col-span-8">
          <ProfileSection
            id="basic"
            letter="A"
            title={t("sections.basic")}
            icon={Store}
            defaultOpen
          >
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5">
              <LockedField label={t("reference")} value={reference} />
              <div>
                <p className="mb-1.5 text-sm font-semibold text-ink">{t("status")}</p>
                <div className="flex min-h-11 items-center">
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
                  autoComplete="organization"
                />
              )}
            </Field>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-ink">{t("photo")}</p>
              <FilePickerDrop
                label={t("photo")}
                hint={t("photoHint")}
                accept="image/jpeg,image/png"
              />
            </div>
            <Field
              label={t("description")}
              hint={t("descriptionHint")}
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
          </ProfileSection>

          <ProfileSection
            id="contact"
            letter="B"
            title={t("sections.contact")}
            icon={Phone}
            defaultOpen={false}
          >
            <Field
              label={t("primaryPhone")}
              required
              hint={t("primaryPhoneHint")}
              error={form.errorFor("primaryPhone")}
            >
              {({ id, describedBy, invalid }) => (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id={id}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    className={cn(inputClass, "min-w-0 flex-1")}
                    value={v.primaryPhone}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    aria-required="true"
                    onChange={(e) => form.update({ primaryPhone: e.target.value })}
                  />
                  {vm.primaryPhoneVerified && v.primaryPhone === vm.primaryPhone ? (
                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-green-ink">
                      <BadgeCheck aria-hidden="true" className="size-4" />
                      {t("verified")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={notConnected}
                      className="inline-flex min-h-11 items-center rounded-xl bg-tint-blue px-4 font-semibold text-deep-blue hover:bg-[#dbe7ff] focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                    >
                      {t("verify")}
                    </button>
                  )}
                </div>
              )}
            </Field>
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5">
              <Field
                label={t("alternatePhone")}
                optionalLabel={tUi("optional")}
                error={form.errorFor("alternatePhone")}
              >
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="tel"
                    inputMode="tel"
                    className={inputClass}
                    value={v.alternatePhone}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => form.update({ alternatePhone: e.target.value })}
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
                    autoComplete="email"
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
            letter="C"
            title={t("sections.address")}
            icon={MapPin}
            badge={<Lock aria-label={tUi("locked")} className="size-4 text-body" />}
            defaultOpen={false}
          >
            <p className="flex items-start gap-2 rounded-xl bg-warning-bg p-3 text-sm text-[#7c3d06]">
              <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {t("addressNote")}
            </p>
            <LockedField label={t("street")} value={vm.address.street} />
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5 lg:grid-cols-4">
              <LockedField label={t("locality")} value={vm.address.locality} />
              <LockedField label={t("city")} value={vm.address.city} />
              <LockedField label={t("state")} value={vm.address.state} />
              <LockedField label={t("pincode")} value={vm.address.pincode} />
            </div>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-ink">{t("mapTitle")}</p>
              <MapPlaceholder label={t("mapPlaceholder")} />
            </div>
            <div>
              <RequestChangeButton label={t("requestAddressChange")} />
            </div>
          </ProfileSection>

          <ProfileSection
            id="services"
            letter="D"
            title={t("sections.services")}
            icon={BriefcaseMedical}
            defaultOpen={false}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {v.services.map((s) => (
                <ToggleCard
                  key={s.key}
                  title={tSvc(`${s.key}.title`)}
                  description={tSvc(`${s.key}.body`)}
                  note={
                    s.key === "order_coordination" || s.key === "other_approved" ? (
                      <span className="rounded-full bg-page px-2 py-0.5 text-xs font-semibold text-body ring-1 ring-line">
                        {tSvc(`${s.key}.note`)}
                      </span>
                    ) : undefined
                  }
                  checked={s.enabled}
                  onChange={(enabled) =>
                    form.update({
                      services: v.services.map((x) => (x.key === s.key ? { ...x, enabled } : x)),
                    })
                  }
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-body italic">{t("servicesCaption")}</p>
              <Link
                href={servicesHref}
                className="inline-flex min-h-11 items-center font-semibold text-brand-blue underline-offset-4 hover:underline"
              >
                {t("manageServices")}
              </Link>
            </div>
          </ProfileSection>

          <ProfileSection
            id="stock"
            letter="E"
            title={t("sections.stock")}
            icon={Package}
            defaultOpen={false}
          >
            <RadioCards
              name="stockMode"
              legend={t("stockLegend")}
              value={v.stockMode}
              onChange={(stockMode) => form.update({ stockMode })}
              options={[
                {
                  value: "confirm_with_shop",
                  title: t("stockConfirm"),
                  description: t("stockConfirmBody"),
                  tag: (
                    <span className="rounded-full bg-tint-green px-2 py-0.5 text-xs font-semibold text-green-ink">
                      {t("recommended")}
                    </span>
                  ),
                },
                {
                  value: "updated_manually",
                  title: t("stockManual"),
                  description: t("stockManualBody"),
                },
              ]}
            />
            <p className="rounded-xl bg-tint-blue-soft p-3 text-sm text-ink ring-1 ring-line">
              {t("stockNote")}
            </p>
          </ProfileSection>

          <ProfileSection
            id="licence"
            letter="F"
            title={t("sections.licence")}
            icon={FileBadge}
            defaultOpen={false}
          >
            <ul className="grid gap-3 md:grid-cols-3">
              {vm.licences.map((l) => (
                <li
                  key={l.kind}
                  className="flex flex-col gap-2 rounded-xl border border-line bg-page p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-ink">
                      {t(l.kind)}
                      {l.kind === "gstin" && !vm.gstinRequired && (
                        <span className="font-normal text-body"> ({tUi("optional")})</span>
                      )}
                    </p>
                    <Status kind="document" value={l.status} />
                  </div>
                  <p className="font-mono text-sm break-all text-deep-blue">{l.number ?? "—"}</p>
                  <p className="text-sm text-body">
                    {l.lastVerifiedOn
                      ? tUi("lastVerified", { date: f.date(format, l.lastVerifiedOn) })
                      : tUi("notVerified")}
                  </p>
                  <p className="text-sm text-body">
                    {l.expiresOn
                      ? tUi("expires", { date: f.date(format, l.expiresOn) })
                      : tUi("noExpiry")}
                  </p>
                </li>
              ))}
            </ul>
            <FilePickerDrop label={t("uploadRenewed")} />
          </ProfileSection>
        </div>

        <aside className="grid content-start gap-3.5 md:gap-5 lg:sticky lg:top-20 lg:col-span-4 lg:self-start">
          <section aria-labelledby="preview-title" className="panel bg-panel p-4 md:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="preview-title"
                className="text-xs font-bold tracking-wide text-body uppercase"
              >
                {t("previewTitle")}
              </h2>
              <span className="rounded-full bg-tint-blue px-2 py-0.5 text-xs font-semibold text-deep-blue">
                {t("previewBadge")}
              </span>
            </div>
            <div className="mt-3 rounded-xl border border-line p-4">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                >
                  <Store className="size-6" />
                </span>
                <div className="min-w-0">
                  <p className="text-base font-semibold break-words text-ink">{v.name || "—"}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-sm text-green-ink">
                    <Clock aria-hidden="true" className="size-4" />
                    {t("previewOpen")}
                  </p>
                  <p className="flex items-center gap-1 text-sm text-body">
                    <MapPin aria-hidden="true" className="size-4" />
                    {vm.address.locality}, {vm.address.city}
                  </p>
                </div>
              </div>
              <div className="mt-3">
                <VerificationBadge level="registered_partner" />
              </div>
              {v.description && (
                <p className="mt-3 line-clamp-3 text-sm text-body">{v.description}</p>
              )}
              <div className="mt-3">
                <MapPlaceholder label={t("mapPlaceholder")} compact />
              </div>
              <div aria-hidden="true" className="mt-3 grid grid-cols-2 gap-2">
                <span className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-tint-blue text-sm font-semibold text-deep-blue">
                  <Navigation className="size-4" />
                  {t("mapTitle")}
                </span>
                <span className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-tint-blue text-sm font-semibold text-deep-blue">
                  <Phone className="size-4" />
                  {t("primaryPhone")}
                </span>
              </div>
            </div>
          </section>
          <section
            aria-labelledby="completeness-title"
            className="panel flex items-center gap-4 bg-panel p-4 md:p-5"
          >
            <ProgressRing
              value={vm.completeness}
              label={`${t("completeness")}: ${vm.completeness}%`}
            />
            <div>
              <h2 id="completeness-title" className="font-bold text-ink">
                {t("completeness")}
              </h2>
              <p className="text-sm text-body">{t("completenessBody")}</p>
            </div>
          </section>
        </aside>
      </div>
    </PortalForm>
  );
}

/** No map embed, no tiles, no pin tool (brief §10): an original placeholder only. */
export function MapPlaceholder({ label, compact = false }: { label: string; compact?: boolean }) {
  return (
    <div
      className={cn(
        "relative flex items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#cbd5e1] bg-tint-blue-soft text-center",
        compact ? "h-24" : "h-40",
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 200 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full opacity-60"
      >
        <path d="M0 70 Q50 50 100 62 T200 44" fill="none" stroke="#d6e4ff" strokeWidth="6" />
        <path d="M40 0 L70 100 M130 0 L150 100" stroke="#e2e8f0" strokeWidth="4" />
      </svg>
      <p className="relative flex max-w-[16rem] items-center gap-1.5 px-3 text-sm font-medium text-body">
        <MapPin aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />
        {label}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// P1 real shops (docs/specs/shop-partner-p1.md §14.3, §14.4)
// ---------------------------------------------------------------------------------------------

/** U7: the real profile's description limit matches the application (Seed 1 samples keep 300). */
export const REAL_DESCRIPTION_MAX = 500;

type LiveValues = { description: string; alternatePhone: string; email: string };

/**
 * The profile of a real shop record. Reviewed items (name, photo, main phone, address, licences) are
 * read-only with Request change; description, alternate phone and email are live and save through the
 * sticky save bar (update_shop_details). The Services, Stock, map and preview blocks (L2) are not shown.
 */
export function RealShopProfileForm({
  vm,
  shopId,
  maskedEmail,
  aside,
  servicesHref,
  locationSlot,
  logo,
}: {
  vm: ShopProfileVM;
  shopId: string;
  maskedEmail: string | null;
  /** S-UI1 §6.2: the patient preview and completeness cards, built by the page. */
  aside?: React.ReactNode;
  /** S-UI1 §6.2: the Services page, linked from a card (no second copy of the switches). */
  servicesHref?: string;
  /** S-UI1: the map pin panel, shown inside C. Address and location. */
  locationSlot?: React.ReactNode;
  /** S-UI1b: 60 s preview links of the current and pending logo (null until the function ships). */
  logo?: { current: string | null; pending: string | null };
}) {
  const t = useTranslations("portal.shop.profile");
  const tState = useTranslations("portal.profileState");
  const tLic = useTranslations("portal.shop.licence");
  const tUi = useTranslations("portal.ui");
  const format = useFormatter();
  const real = vm.real!;
  const current = { name: vm.name, primaryPhone: vm.primaryPhone, real };
  const validate = (v: LiveValues): FormError[] => {
    const out: FormError[] = [];
    if (v.description.length > REAL_DESCRIPTION_MAX)
      out.push({ field: "description", message: t("descriptionTooLongReal") });
    if (v.alternatePhone.trim() && !isValidPhone(v.alternatePhone))
      out.push({ field: "alternatePhone", message: t("phoneInvalid") });
    if (v.email.trim() && !isValidEmail(v.email))
      out.push({ field: "email", message: t("emailInvalid") });
    return out;
  };
  const form = usePortalForm<LiveValues>(
    { description: vm.description, alternatePhone: vm.alternatePhone, email: vm.email },
    validate,
    {
      onSave: (v) =>
        updateShopDetails({
          shopId,
          description: v.description.trim(),
          alternatePhone: v.alternatePhone.trim() ? normalisePhone(v.alternatePhone) : "",
          email: v.email.trim(),
        }),
      fieldNames: {
        description: "description",
        alternate_phone: "alternatePhone",
        business_email: "email",
      },
    },
  );
  const v = form.values;
  const stateLine = real.profile.verifiedOn
    ? tState("verifiedOn", { date: f.date(format, real.profile.verifiedOn) })
    : tState("registered");
  return (
    <PortalForm id="shop-profile" form={form}>
      <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)] gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-12">
        <div className="grid min-w-0 content-start gap-3.5 md:gap-5 lg:col-span-8">
          <ProfileSection
            id="basic"
            letter="A"
            title={t("sections.basic")}
            icon={Store}
            defaultOpen
          >
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5">
              <LockedField label={t("shopReference")} value={real.reference} />
              <div>
                <p className="mb-1.5 text-sm font-semibold text-ink">{t("status")}</p>
                <div className="flex min-h-11 flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-tint-blue px-2 py-0.5 text-xs font-semibold text-deep-blue">
                    {tState(`states.${real.profile.state}`)}
                  </span>
                  <span className="text-sm text-body">{stateLine}</span>
                </div>
              </div>
            </div>
            <div className="grid gap-2">
              <LockedField label={t("name")} value={vm.name} />
              <ChangeControl
                kind="display_name"
                shopId={shopId}
                current={current}
                maskedEmail={maskedEmail}
              />
            </div>
            <div className="grid gap-2">
              <p className="text-sm font-semibold text-ink">{t("photo")}</p>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border border-line p-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <ShopPhotoTile
                  url={logo?.current ?? null}
                  name={vm.name}
                  caption={
                    logo?.current
                      ? t("photoCurrent")
                      : vm.hasPhoto
                        ? t("photoOnFile")
                        : t("photoNone")
                  }
                />
                <div className="flex min-w-0 flex-col justify-center gap-2 rounded-lg border border-dashed border-line bg-page p-4 text-center">
                  <p className="font-semibold text-ink">{t("photoUploadTitle")}</p>
                  <p className="text-sm text-body">{t("photoUploadHint")}</p>
                  {logo?.pending && (
                    <div className="mx-auto flex items-center gap-2 text-sm text-body">
                      <span className="flex size-10 items-center justify-center overflow-hidden rounded-md bg-tint-blue ring-1 ring-line">
                        <LogoImage url={logo.pending} name={vm.name} className="size-full" />
                      </span>
                      {t("photoPending")}
                    </div>
                  )}
                  <div className="flex justify-center">
                    <ChangeControl
                      kind="logo"
                      label={tLic("photoChange")}
                      shopId={shopId}
                      current={current}
                      maskedEmail={maskedEmail}
                    />
                  </div>
                </div>
              </div>
            </div>
            <Field
              label={t("description")}
              hint={t("descriptionHintReal")}
              error={form.errorFor("description")}
              counter={tUi("characters", {
                count: v.description.length,
                max: REAL_DESCRIPTION_MAX,
              })}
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
          </ProfileSection>

          <ProfileSection
            id="contact"
            letter="B"
            title={t("sections.contact")}
            icon={Phone}
            defaultOpen
          >
            <div className="grid gap-2">
              <div className="flex flex-wrap items-end gap-2">
                <LockedField
                  label={t("primaryPhone")}
                  value={vm.primaryPhone}
                  className="min-w-0 flex-1"
                />
                <span className="inline-flex min-h-11 items-center gap-2 text-sm text-body">
                  {t("verify")} <SoonPill />
                </span>
              </div>
              <p className="text-sm text-body">{t("primaryPhoneHintReal")}</p>
              <ChangeControl
                kind="primary_phone"
                shopId={shopId}
                current={current}
                maskedEmail={maskedEmail}
              />
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5">
              <Field
                label={t("alternatePhone")}
                optionalLabel={tUi("optional")}
                error={form.errorFor("alternatePhone")}
              >
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="tel"
                    inputMode="tel"
                    className={inputClass}
                    value={v.alternatePhone}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    onChange={(e) => form.update({ alternatePhone: e.target.value })}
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
                    autoComplete="email"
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
            letter="C"
            title={t("sections.address")}
            icon={MapPin}
            badge={<Lock aria-label={tUi("locked")} className="size-4 text-body" />}
            defaultOpen
          >
            <LockedField label={t("street")} value={vm.address.street} />
            <div className="grid gap-3.5 sm:grid-cols-2 md:gap-5 lg:grid-cols-4">
              <LockedField label={t("locality")} value={vm.address.locality} />
              <LockedField label={t("city")} value={vm.address.city} />
              <LockedField label={t("state")} value={vm.address.state} />
              <LockedField label={t("pincode")} value={vm.address.pincode} />
            </div>
            {locationSlot}
            <ChangeControl
              kind="address"
              label={t("requestAddressChange")}
              shopId={shopId}
              current={current}
              maskedEmail={maskedEmail}
            />
          </ProfileSection>

          {servicesHref && (
            <section
              aria-labelledby="services-card-title"
              className="panel flex flex-wrap items-center justify-between gap-3 bg-panel p-4 sm:p-5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                >
                  <BriefcaseMedical className="size-5" />
                </span>
                <div className="min-w-0">
                  <h2 id="services-card-title" className="text-base font-semibold text-ink">
                    <span className="mr-1 hidden text-body sm:inline">D.</span>
                    {t("servicesCardTitle")}
                  </h2>
                  <p className="text-sm text-body">{t("servicesCardBody")}</p>
                </div>
              </div>
              <Link href={servicesHref} className={buttonClass.secondary}>
                {t("servicesCardLink")}
              </Link>
            </section>
          )}

          <ProfileSection
            id="licence"
            letter={servicesHref ? "E" : "D"}
            title={t("sections.licence")}
            icon={FileBadge}
            defaultOpen
          >
            <p className="text-sm text-body">{tLic("renewHint")}</p>
            <ul className="grid gap-3 md:grid-cols-3">
              {vm.licences.map((l) => (
                <li
                  key={l.kind}
                  className="flex flex-col gap-2 rounded-xl border border-line bg-page p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-ink">{t(l.kind)}</p>
                    <Status kind="document" value={l.status} />
                  </div>
                  <p className="font-mono text-sm break-all text-deep-blue">{l.number ?? "—"}</p>
                  {l.reason && (
                    <p className="text-sm text-ink">
                      {tLic("needsUpdateReason", { reason: l.reason })}
                    </p>
                  )}
                  <p className="text-sm text-body">
                    {l.lastVerifiedOn
                      ? tUi("lastVerified", { date: f.date(format, l.lastVerifiedOn) })
                      : tUi("notVerified")}
                  </p>
                  <p className="text-sm text-body">
                    {l.expiresOn
                      ? tUi("expires", { date: f.date(format, l.expiresOn) })
                      : tUi("noExpiry")}
                  </p>
                  {l.kind !== "gstin" && (
                    <ChangeControl
                      kind={l.kind}
                      label={tLic("uploadRenewed")}
                      shopId={shopId}
                      current={current}
                      maskedEmail={maskedEmail}
                    />
                  )}
                </li>
              ))}
            </ul>
          </ProfileSection>
        </div>

        <aside className="grid min-w-0 content-start gap-3.5 md:gap-5 lg:col-span-4 xl:sticky xl:top-20 xl:self-start">
          {aside ?? (
            <section
              aria-labelledby="completeness-title"
              className="panel flex items-center gap-4 bg-panel p-4 md:p-5"
            >
              <ProgressRing
                value={vm.completeness}
                label={`${t("completeness")}: ${vm.completeness}%`}
              />
              <div>
                <h2 id="completeness-title" className="font-bold text-ink">
                  {t("completeness")}
                </h2>
                <p className="text-sm text-body">{t("completenessBody")}</p>
              </div>
            </section>
          )}
        </aside>
      </div>
    </PortalForm>
  );
}

/**
 * S-UI1: the shop photo as patients would see it, or the shop's initial when there is no preview link
 * (no photo yet, or the preview function is not available).
 */
export function ShopPhotoTile({
  url,
  name,
  caption,
  className,
}: {
  url: string | null;
  name: string;
  caption: string;
  className?: string;
}) {
  return (
    <figure
      className={cn(
        "relative flex aspect-[2/1] min-w-0 items-center justify-center overflow-hidden rounded-lg bg-tint-blue sm:aspect-[4/3]",
        className,
      )}
    >
      <LogoImage
        url={url}
        name={name}
        className="absolute inset-0 size-full"
        initialClassName="text-4xl"
      />
      <figcaption className="absolute bottom-2 left-2 rounded-md bg-ink/75 px-2 py-0.5 text-xs font-medium text-white">
        {caption}
      </figcaption>
    </figure>
  );
}

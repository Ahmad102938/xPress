"use client";
import { useRouter } from "@/i18n/navigation";

import { useState } from "react";
import {
  Building2,
  CalendarDays,
  CalendarOff,
  Clock,
  Eye,
  Lightbulb,
  Plus,
  Store,
} from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  useFeedback,
} from "@acurexpress/ui";
import type { HoursVM, SpecialDay } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { Field, inputClass, Switch } from "@/features/portal-shell/ui/fields";
import { PortalForm, usePortalForm, type FormError } from "@/features/portal-shell/ui/form";
import { hoursProblem } from "@/features/portal-shell/ui/hours";
import { StatusBadge } from "@/features/portal-shell/ui/status-badge";
import { time12, toMinutes } from "@/features/portal-shell/ui/time";
import { TimePicker } from "@/features/portal-shell/ui/time-picker";
import { WeekdayHoursEditor } from "@/features/portal-shell/ui/weekday-hours-editor";
import { useReturnFocus } from "@/features/portal-shell/ui/return-focus";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { seedToWeek } from "@/portal/data/translate-shop";
import {
  removeClinicSpecialDay,
  saveClinicHours,
  saveClinicSpecialDay,
} from "@/features/clinic-team/actions";
import { removeShopSpecialDay, saveShopHours, saveShopSpecialDay } from "./actions";
import type { ShopActionResult } from "./result";

/** Opening hours and holidays (brief §10 Shop › Hours). Also used for clinic hours (no temp-closed). */
export function HoursForm({
  vm,
  businessName,
  today,
  weekday,
  showTemporarilyClosed = true,
  showSpecialDays = true,
  formId = "hours",
  below,
  shopId,
  clinicId,
}: {
  vm: HoursVM;
  businessName: string;
  today: string;
  weekday: number;
  showTemporarilyClosed?: boolean;
  showSpecialDays?: boolean;
  formId?: string;
  /** Extra read-only content under the left column (clinic: the per-doctor overview). */
  below?: React.ReactNode;
  /**
   * P1 real shops (docs/specs/shop-partner-p1.md §14.3, U6): the sticky bar saves the week and the
   * closure (save_shop_hours); special days save or remove from their dialog; "Until I reopen"; 24:00
   * as a closing time; the two extra hours checks. Absent: Seed 1 behaviour, unchanged.
   */
  shopId?: string;
  /** C2b-1: a real clinic (its workspace id): the same form saves through the clinic hours actions. */
  clinicId?: string;
}) {
  const t = useTranslations("portal.shop.hours");
  const tH = useTranslations("portal.hours");
  const tUi = useTranslations("portal.ui");
  const tl = f.loose(tH);
  const format = useFormatter();
  const tErr = useTranslations("portal.shop.errors");
  const router = useRouter();
  const { toast } = useFeedback();
  const ownerId = shopId ?? clinicId;
  const real = ownerId !== undefined;
  const save =
    clinicId !== undefined
      ? { hours: saveClinicHours, special: saveClinicSpecialDay, remove: removeClinicSpecialDay }
      : { hours: saveShopHours, special: saveShopSpecialDay, remove: removeShopSpecialDay };
  const maxIntervals = real ? (vm.limits?.maxIntervalsPerDay ?? 3) : undefined;
  const failed = (result: Extract<ShopActionResult, { ok: false }>) => {
    const key = tErr.has(result.error as never) ? result.error : "unavailable";
    toast({ variant: "error", title: tErr("title"), description: tErr(key as never) });
  };
  const validate = (v: HoursVM): FormError[] => {
    const out: FormError[] = [];
    for (const d of v.weekly) {
      const p = hoursProblem(d, { maxIntervals });
      if (p)
        out.push({
          field: `day-${d.day}`,
          message: tH("dayError", { day: tl(`days.${d.day}`), problem: tH(`problems.${p}`) }),
        });
    }
    const tc = v.temporarilyClosed;
    if (real && tc.on && !tc.from) out.push({ field: "temp", message: t("tempDates") });
    else if (!real && tc.on && (!tc.from || !tc.to))
      out.push({ field: "temp", message: t("tempDates") });
    else if (tc.on && tc.from && tc.to && tc.to < tc.from)
      out.push({ field: "temp", message: t("tempOrder") });
    return out;
  };
  const form = usePortalForm<HoursVM>(vm, validate, {
    onSave: real
      ? (values) =>
          save.hours({
            shopId: ownerId,
            week: seedToWeek(values.weekly),
            closure: values.temporarilyClosed.on
              ? {
                  on: true,
                  starts_on: values.temporarilyClosed.from!,
                  ends_on: values.temporarilyClosed.to,
                  note: values.temporarilyClosed.note.trim() || null,
                }
              : { on: false },
          })
      : undefined,
    fieldNames: { starts_on: "temp", ends_on: "temp", note: "temp" },
  });
  const v = form.values;
  // Real shops: special days are saved one by one, so the list comes from the server (refreshed).
  const specialDays = real ? vm.specialDays : v.specialDays;
  const saveSpecial = async (day: SpecialDay): Promise<void> => {
    if (!real) return;
    const result = await save.special({
      shopId: ownerId,
      id: day.id.startsWith("sd-") || day.id === "new" ? null : day.id,
      date: day.date,
      label: day.note.trim(),
      closed: day.closed,
      intervals: day.closed || !day.from || !day.to ? [] : [[day.from, day.to]],
    });
    if (!result.ok) return failed(result);
    toast({ variant: "success", title: t("specialSaved") });
    setEditing(null);
    router.refresh();
  };
  const removeSpecial = async (id: string): Promise<boolean> => {
    if (!real) return true;
    const result = await save.remove({ shopId: ownerId, id });
    if (!result.ok) {
      failed(result);
      return false;
    }
    toast({ variant: "success", title: t("specialRemoved") });
    router.refresh();
    return true;
  };
  const [editing, setEditing] = useState<SpecialDay | "new" | null>(null);

  const closedDays = v.weekly.filter((d) => !d.open).map((d) => tl(`days.${d.day}`));
  const todayRow = v.weekly.find((d) => d.day === weekday);
  const special = specialDays.find((s) => s.date === today);
  const openToday = !v.temporarilyClosed.on && (special ? !special.closed : !!todayRow?.open);
  const hoursToday =
    special && !special.closed
      ? [special.from, special.to]
      : todayRow?.open
        ? [todayRow.from, todayRow.to]
        : null;

  return (
    <PortalForm id={formId} form={form}>
      <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)] gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-12">
        <div className="grid min-w-0 content-start gap-3.5 md:gap-5 lg:col-span-8">
          <Card title={t("weekly")} description={t("weeklySub")} icon={Clock}>
            <WeekdayHoursEditor
              value={v.weekly}
              onChange={(weekly) => form.update({ weekly })}
              showErrors={form.submitted}
              idBase={formId}
              maxIntervals={maxIntervals}
              midnightLabel={real ? t("midnight") : undefined}
            />
            <p className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-sm text-body">
              <CalendarOff aria-hidden="true" className="size-4" />
              {closedDays.length
                ? t("weeklyClosure", { days: closedDays.join(", ") })
                : t("noWeeklyClosure")}
            </p>
          </Card>

          {showSpecialDays && (
            <Card
              title={t("special")}
              description={t("specialSub")}
              icon={CalendarDays}
              action={
                <button
                  type="button"
                  onClick={() => setEditing("new")}
                  className={buttonClass.primary}
                >
                  <Plus aria-hidden="true" className="size-5" />
                  {t("addSpecial")}
                </button>
              }
            >
              {specialDays.length === 0 ? (
                <p className="text-body">{t("noSpecial")}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {specialDays.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                      <span className="w-32 font-semibold text-ink">{f.date(format, s.date)}</span>
                      <span className="min-w-0 flex-1 text-ink">{s.note}</span>
                      {s.closed ? (
                        <StatusBadge tone="neutral" label={t("closedDay")} />
                      ) : (
                        <StatusBadge
                          tone="info"
                          icon={Clock}
                          label={t("specialHours", { from: time12(s.from), to: time12(s.to) })}
                        />
                      )}
                      <span className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setEditing(s)}
                          className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-brand-blue hover:bg-tint-blue"
                          aria-label={`${t("editSpecial")}: ${s.note}`}
                        >
                          {tUi("edit")}
                        </button>
                        {real ? (
                          <ConfirmDialog
                            trigger={
                              <button
                                type="button"
                                className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-[#a1121a] hover:bg-[#fdecec]"
                                aria-label={`${tUi("remove")}: ${s.note}`}
                              >
                                {tUi("remove")}
                              </button>
                            }
                            title={t("removeTitle")}
                            description={t("removeBody")}
                            confirmLabel={t("removeConfirm")}
                            onConfirm={() => removeSpecial(s.id)}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              form.update({
                                specialDays: v.specialDays.filter((x) => x.id !== s.id),
                              })
                            }
                            className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-[#a1121a] hover:bg-[#fdecec]"
                            aria-label={`${tUi("remove")}: ${s.note}`}
                          >
                            {tUi("remove")}
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <SpecialDayDialog
                value={editing}
                onClose={() => setEditing(null)}
                onSave={(day) => {
                  if (real) return void saveSpecial(day);
                  const exists = v.specialDays.some((x) => x.id === day.id);
                  form.update({
                    specialDays: exists
                      ? v.specialDays.map((x) => (x.id === day.id ? day : x))
                      : [...v.specialDays, day].sort((a, b) => (a.date < b.date ? -1 : 1)),
                  });
                  setEditing(null);
                }}
              />
            </Card>
          )}

          {showTemporarilyClosed && (
            <TemporarilyClosed
              value={v.temporarilyClosed}
              onChange={(temporarilyClosed) => form.update({ temporarilyClosed })}
              error={form.errorFor("temp")}
              allowOpenEnded={real}
              clinic={clinicId !== undefined}
            />
          )}
          {below}
        </div>

        <aside className="grid min-w-0 content-start gap-3.5 md:gap-5 lg:col-span-4 xl:sticky xl:top-20 xl:self-start">
          <Card title={t("previewTitle")} icon={Eye}>
            <div className="rounded-xl bg-tint-blue-soft p-4 ring-1 ring-line">
              <p className="text-xs font-bold tracking-wide text-body uppercase">
                {t("previewNow")}
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <StatusBadge
                  tone={openToday ? "success" : "neutral"}
                  label={openToday ? tH("open") : tH("closed")}
                  size="md"
                />
                {openToday && hoursToday && (
                  <span className="font-semibold whitespace-nowrap text-ink tabular-nums">
                    {time12(hoursToday[0])} – {time12(hoursToday[1])}
                  </span>
                )}
              </div>
            </div>
            <p className="mt-3 text-xs font-bold tracking-wide text-body uppercase md:mt-4">
              {real ? t("previewListingReal") : t("previewListing")}
            </p>
            <div className="mt-2 flex items-start gap-3 rounded-xl border border-line p-3">
              <span
                aria-hidden="true"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
              >
                {clinicId !== undefined ? (
                  <Building2 className="size-5" />
                ) : (
                  <Store className="size-5" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-bold break-words text-ink">{businessName}</p>
                <p className="mt-1 text-sm text-body">
                  {v.temporarilyClosed.on
                    ? tH("closed")
                    : openToday && hoursToday
                      ? `${tH("open")} · ${time12(hoursToday[0])} – ${time12(hoursToday[1])}`
                      : tH("closed")}
                </p>
              </div>
            </div>
          </Card>
          <Card title={t("tipsTitle")} icon={Lightbulb}>
            <ul className="grid gap-2 text-sm text-body">
              <li>{real ? t("tip1Real") : t("tip1")}</li>
              <li>{real ? t("tip2Real") : t("tip2")}</li>
              {showTemporarilyClosed && <li>{real ? t("tip3Real") : t("tip3")}</li>}
            </ul>
          </Card>
        </aside>
      </div>
    </PortalForm>
  );
}

function TemporarilyClosed({
  value,
  onChange,
  error,
  allowOpenEnded = false,
  clinic = false,
}: {
  value: HoursVM["temporarilyClosed"];
  onChange: (v: HoursVM["temporarilyClosed"]) => void;
  error: string | null;
  /** P1 real shops (U6): "Until I reopen" leaves the end date empty. */
  allowOpenEnded?: boolean;
  /** C2b-1: clinic wording. */
  clinic?: boolean;
}) {
  const untilReopen = allowOpenEnded && value.on && value.to === null;
  const t = useTranslations("portal.shop.hours");
  const tUi = useTranslations("portal.ui");
  return (
    <Card
      title={t("tempTitle")}
      description={allowOpenEnded ? t("tempBodyReal") : t("tempBody")}
      icon={CalendarOff}
      action={
        <Switch
          checked={value.on}
          onChange={(on) => onChange({ ...value, on })}
          label={t("tempTitle")}
        />
      }
    >
      {value.on && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("tempFrom")} required error={error}>
            {({ id, describedBy, invalid }) => (
              <input
                id={id}
                type="date"
                className={inputClass}
                value={value.from ?? ""}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                onChange={(e) => onChange({ ...value, from: e.target.value || null })}
              />
            )}
          </Field>
          <Field label={t("tempTo")} required={!allowOpenEnded}>
            {({ id }) => (
              <input
                id={id}
                type="date"
                className={inputClass}
                value={value.to ?? ""}
                disabled={untilReopen}
                onChange={(e) => onChange({ ...value, to: e.target.value || null })}
              />
            )}
          </Field>
          {allowOpenEnded && (
            <label className="flex min-h-11 items-center gap-3 font-medium text-ink sm:col-span-2">
              <input
                type="checkbox"
                className="size-5 accent-brand-blue"
                checked={untilReopen}
                onChange={(e) => onChange({ ...value, to: e.target.checked ? null : value.from })}
              />
              {t("untilReopen")}
            </label>
          )}
          <Field
            label={allowOpenEnded ? t("tempNoteReal") : t("tempNote")}
            optionalLabel={tUi("optional")}
            className="sm:col-span-2"
          >
            {({ id }) => (
              <input
                id={id}
                className={inputClass}
                value={value.note}
                maxLength={120}
                onChange={(e) => onChange({ ...value, note: e.target.value })}
              />
            )}
          </Field>
        </div>
      )}
      <p
        className={cn(
          "rounded-xl bg-tint-blue-soft p-3 text-sm text-ink ring-1 ring-line",
          value.on && "mt-3 md:mt-4",
        )}
      >
        {allowOpenEnded ? t(clinic ? "tempInfoClinic" : "tempInfoReal") : t("tempInfo")}
      </p>
    </Card>
  );
}

function SpecialDayDialog({
  value,
  onClose,
  onSave,
}: {
  value: SpecialDay | "new" | null;
  onClose: () => void;
  onSave: (d: SpecialDay) => void;
}) {
  const t = useTranslations("portal.shop.hours");
  const tUi = useTranslations("portal.ui");
  const tH = useTranslations("portal.hours");
  const open = value !== null;
  const initial: SpecialDay =
    value && value !== "new"
      ? value
      : { id: "new", date: "", note: "", closed: true, from: "10:00", to: "14:00" };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <SpecialDayBody
          key={initial.id}
          initial={initial}
          isNew={value === "new"}
          onSave={onSave}
          onClose={onClose}
          t={t}
          tUi={tUi}
          tH={tH}
        />
      )}
    </Dialog>
  );
}

function SpecialDayBody({
  initial,
  isNew,
  onSave,
  onClose,
  t,
  tUi,
  tH,
}: {
  initial: SpecialDay;
  isNew: boolean;
  onSave: (d: SpecialDay) => void;
  onClose: () => void;
  t: ReturnType<typeof useTranslations<"portal.shop.hours">>;
  tUi: ReturnType<typeof useTranslations<"portal.ui">>;
  tH: ReturnType<typeof useTranslations<"portal.hours">>;
}) {
  const [d, setD] = useState(initial);
  const [tried, setTried] = useState(false);
  const focus = useReturnFocus();
  const dateError = tried && !d.date ? t("dateRequired") : null;
  const noteError = tried && !d.note.trim() ? t("noteRequired") : null;
  const hoursError =
    tried && !d.closed && d.from && d.to && toMinutes(d.to) <= toMinutes(d.from)
      ? tH("problems.closeBeforeOpen")
      : null;
  return (
    <DialogContent closeLabel={tUi("close")} className="max-w-lg" {...focus}>
      <DialogTitle>{isNew ? t("addSpecial") : t("editSpecial")}</DialogTitle>
      <DialogDescription>{t("specialSub")}</DialogDescription>
      <div className="grid gap-4">
        <Field label={t("date")} required error={dateError}>
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              type="date"
              className={inputClass}
              value={d.date}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setD({ ...d, date: e.target.value })}
            />
          )}
        </Field>
        <Field label={t("occasion")} required error={noteError}>
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              className={inputClass}
              value={d.note}
              maxLength={60}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(e) => setD({ ...d, note: e.target.value })}
            />
          )}
        </Field>
        <label className="flex min-h-11 items-center gap-3 font-medium text-ink">
          <input
            type="checkbox"
            className="size-5 accent-brand-blue"
            checked={d.closed}
            onChange={(e) => setD({ ...d, closed: e.target.checked })}
          />
          {t("closedThatDay")}
        </label>
        {!d.closed && (
          <div className="flex flex-wrap items-center gap-2">
            <TimePicker
              label={tH("from")}
              value={d.from ?? "10:00"}
              onChange={(from) => setD({ ...d, from })}
              invalid={!!hoursError}
            />
            <span aria-hidden="true">–</span>
            <TimePicker
              label={tH("to")}
              value={d.to ?? "14:00"}
              onChange={(to) => setD({ ...d, to })}
              invalid={!!hoursError}
            />
            {hoursError && <p className="w-full text-sm font-medium text-error">{hoursError}</p>}
          </div>
        )}
        <p className="text-sm text-body">{tH("ist")}</p>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} className={buttonClass.outline}>
          {tUi("cancel")}
        </button>
        <button
          type="button"
          className={buttonClass.primary}
          onClick={() => {
            setTried(true);
            if (
              !d.date ||
              !d.note.trim() ||
              (!d.closed && d.from && d.to && toMinutes(d.to) <= toMinutes(d.from))
            )
              return;
            // A new row gets its id when it is added (event handler, not render).
            onSave(d.id === "new" ? { ...d, id: `sd-${Date.now()}` } : d);
          }}
        >
          {isNew ? tUi("add") : tUi("save")}
        </button>
      </div>
    </DialogContent>
  );
}

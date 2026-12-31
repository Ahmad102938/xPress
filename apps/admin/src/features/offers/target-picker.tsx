"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn, Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@acurexpress/ui";
import { field, focusRing, primaryButton, textLink } from "@/lib/ui";
import { findPartners } from "./actions";
import type { TargetKey, TargetOption } from "./targets";

/** OF1: choose any number of cities, specialities, clinics or doctors from a searchable list. */
export function TargetPicker({
  name,
  options,
  selected,
  names,
  onChange,
  cities = [],
  specialities = [],
  capped = false,
  error,
}: {
  name: TargetKey;
  options: TargetOption[];
  selected: string[];
  /** Names of saved choices that the list no longer has. */
  names: Record<string, string>;
  onChange: (next: string[]) => void;
  /** Offered as filters when there are any. */
  cities?: TargetOption[];
  specialities?: TargetOption[];
  /** The list is not complete: offer a search through all of them. */
  capped?: boolean;
  error: string | null;
}) {
  const t = useTranslations("offers.pick");
  const id = useId();
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [speciality, setSpeciality] = useState("");
  const [found, setFound] = useState<TargetOption[]>([]);
  const [failed, setFailed] = useState(false);
  const [searching, search] = useTransition();
  const all = useMemo(() => {
    const known = new Set(options.map((o) => o.value));
    return [...options, ...found.filter((o) => !known.has(o.value))];
  }, [options, found]);
  const label = (value: string) =>
    all.find((o) => o.value === value)?.label ?? names[value] ?? value;
  const text = q.trim().toLowerCase();
  const shown = all.filter(
    (o) =>
      (!text || `${o.label} ${o.note ?? ""} ${o.value}`.toLowerCase().includes(text)) &&
      (!city || o.cities.includes(city)) &&
      (!speciality || o.specialities.includes(speciality)),
  );
  const extra = shown.filter((o) => !selected.includes(o.value));
  const filter = (
    key: "city" | "speciality",
    value: string,
    set: (v: string) => void,
    list: TargetOption[],
  ) =>
    list.length > 1 && (
      <select
        aria-label={t(`filter.${key}`)}
        value={value}
        onChange={(e) => set(e.target.value)}
        className={cn(field, "mt-0 min-w-0 flex-1 px-2 text-sm")}
      >
        <option value="">{t(`any.${key}`)}</option>
        {list.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  return (
    <div className="min-w-0">
      <p id={`${id}-label`} className="text-sm font-semibold text-ink">
        {t(`label.${name}`)}
      </p>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            name={name}
            aria-labelledby={`${id}-label ${id}-value`}
            aria-describedby={error ? `${id}-error` : undefined}
            className={cn(
              field,
              "flex cursor-pointer items-center justify-between gap-2 text-left",
              error && "border-error",
            )}
          >
            <span id={`${id}-value`}>
              {selected.length === 0 ? t(`all.${name}`) : t("chosen", { count: selected.length })}
            </span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-labelledby={`${id}-label`}
          collisionPadding={8}
          className="grid max-h-[min(28rem,var(--radix-popover-content-available-height))] w-[max(var(--radix-popover-trigger-width),18rem)] max-w-[calc(100vw-1rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-2 p-3"
        >
          <div className="grid gap-2">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-3.5 left-3 size-4 text-body"
              />
              <input
                type="search"
                aria-label={t(`search.${name}`)}
                placeholder={t("searchHint")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                className={cn(field, "mt-0 pl-9")}
              />
            </div>
            {(cities.length > 1 || specialities.length > 1) && (
              <div className="flex gap-2">
                {filter("city", city, setCity, cities)}
                {filter("speciality", speciality, setSpeciality, specialities)}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4">
            {extra.length > 0 && (
              <button
                type="button"
                className={textLink}
                onClick={() => onChange([...selected, ...extra.map((o) => o.value)])}
              >
                {t("addShown", { count: extra.length })}
              </button>
            )}
            {selected.length > 0 && (
              <button type="button" className={textLink} onClick={() => onChange([])}>
                {t("clear")}
              </button>
            )}
            {capped && text.length >= 2 && (
              <button
                type="button"
                className={textLink}
                disabled={searching}
                onClick={() =>
                  search(async () => {
                    const r = await findPartners({ kind: name, q: text }).catch(() => null);
                    setFailed(!r);
                    if (r) setFound((old) => [...old, ...r]);
                  })
                }
              >
                {searching ? t("searching") : t("searchAll")}
              </button>
            )}
            {failed && (
              <p role="alert" className="text-error">
                {t("searchFailed")}
              </p>
            )}
          </div>
          <ul className="min-h-0 overflow-y-auto rounded-lg border border-line">
            {shown.map((o) => (
              <li key={o.value} className="border-b border-line last:border-b-0">
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-1.5 hover:bg-tint-blue-soft">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-brand-blue"
                    checked={selected.includes(o.value)}
                    onChange={(e) =>
                      onChange(
                        e.target.checked
                          ? [...selected, o.value]
                          : selected.filter((v) => v !== o.value),
                      )
                    }
                  />
                  <span className="min-w-0 text-ink">
                    <span className="block font-semibold break-words">{o.label}</span>
                    {o.note && <span className="block text-[13px] text-body">{o.note}</span>}
                  </span>
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="p-3">{t("nothing")}</li>}
          </ul>
          <PopoverClose asChild>
            <button type="button" className={primaryButton}>
              {t("done")}
            </button>
          </PopoverClose>
        </PopoverContent>
      </Popover>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm font-semibold text-error">
          {error}
        </p>
      )}
      {selected.length > 0 && (
        <ul aria-label={t(`label.${name}`)} className="mt-2 flex flex-wrap gap-1.5">
          {selected.slice(0, 12).map((v) => (
            <li
              key={v}
              className="flex max-w-full items-center rounded-full border border-line bg-tint-blue-soft pl-3 text-sm text-ink"
            >
              <span className="min-w-0 truncate">{label(v)}</span>
              <button
                type="button"
                aria-label={t("remove", { name: label(v) })}
                className={cn(
                  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-full pointer-coarse:size-11",
                  focusRing,
                )}
                onClick={() => onChange(selected.filter((x) => x !== v))}
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </li>
          ))}
          {selected.length > 12 && (
            <li className="self-center text-sm text-body">
              {t("more", { count: selected.length - 12 })}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

"use client";

import { useId } from "react";
import { cn } from "@acurexpress/ui";
import { Switch } from "./fields";

/** A card with a title, description and an on/off switch. */
export function ToggleCard({
  title,
  description,
  note,
  checked,
  onChange,
  icon,
  disabled,
}: {
  title: string;
  description?: string;
  note?: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  icon?: React.ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div
      className={cn(
        "flex gap-3 rounded-xl border px-3.5 py-3",
        description || note ? "items-start" : "items-center",
        checked ? "border-brand-line bg-tint-blue-soft" : "border-line bg-panel",
      )}
    >
      {icon && (
        <span
          aria-hidden="true"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-tint-blue text-brand-blue"
        >
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p id={`${id}-t`} className="text-sm font-semibold text-ink">
          {title}
        </p>
        {description && <p className="mt-0.5 text-sm text-body">{description}</p>}
        {note && <div className="mt-2">{note}</div>}
      </div>
      <Switch checked={checked} onChange={onChange} labelledBy={`${id}-t`} disabled={disabled} />
    </div>
  );
}

/** Radio cards: a native radio group styled as cards (arrow keys work). */
export function RadioCards<V extends string>({
  name,
  legend,
  value,
  onChange,
  options,
}: {
  name: string;
  legend: string;
  value: V;
  onChange: (v: V) => void;
  options: { value: V; title: string; description?: string; tag?: React.ReactNode }[];
}) {
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      <div className="grid gap-3">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-xl border p-4 focus-within:ring-2 focus-within:ring-brand-blue",
              value === o.value
                ? "border-brand-blue bg-tint-blue-soft"
                : "border-line bg-panel hover:bg-page",
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="mt-1 size-5 shrink-0 accent-brand-blue"
            />
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                {o.title}
                {o.tag}
              </span>
              {o.description && (
                <span className="mt-0.5 block text-sm text-body">{o.description}</span>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

"use client";

import { cn } from "@acurexpress/ui";
import { inputClass } from "./fields";
import { TIME_OPTIONS, time12 } from "./time";

/** 12-hour time select (native, so it works with every keyboard and screen reader). Values are 24h IST. */
export function TimePicker({
  value,
  onChange,
  label,
  invalid,
  describedBy,
  id,
  className,
  midnightLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  invalid?: boolean;
  describedBy?: string;
  id?: string;
  className?: string;
  /** P1 closing times only: adds 24:00 (end of the day) with this label (U6). */
  midnightLabel?: string;
}) {
  return (
    <select
      id={id}
      aria-label={id ? undefined : label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(inputClass, "w-auto min-w-[7.5rem] pr-8 tabular-nums", className)}
    >
      {TIME_OPTIONS.map((t) => (
        <option key={t} value={t}>
          {time12(t)}
        </option>
      ))}
      {midnightLabel && <option value="24:00">{midnightLabel}</option>}
    </select>
  );
}

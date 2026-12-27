"use client";

import { Minus, Plus } from "lucide-react";
import { cn } from "@acurexpress/ui";
import { inputClass } from "./fields";

/**
 * UI-R1: a whole-number field with − and + buttons (44px targets). Typing still works; the buttons only step
 * within min..max. The value stays a string so the form's own validation decides (empty is allowed).
 */
export function NumberStepper({
  id,
  value,
  onChange,
  min,
  max,
  decreaseLabel,
  increaseLabel,
  describedBy,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  decreaseLabel: string;
  increaseLabel: string;
  describedBy?: string;
  invalid?: boolean;
}) {
  const n = /^\d+$/.test(value.trim()) ? Number(value.trim()) : null;
  const step = (by: number) => {
    const next = n === null ? (by > 0 ? min : max) : Math.min(max, Math.max(min, n + by));
    onChange(String(next));
  };
  const button =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-input bg-panel text-ink hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none disabled:opacity-40";
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={button}
        aria-label={decreaseLabel}
        aria-controls={id}
        disabled={n !== null && n <= min}
        onClick={() => step(-1)}
      >
        <Minus aria-hidden="true" className="size-4" />
      </button>
      <input
        id={id}
        inputMode="numeric"
        maxLength={2}
        className={cn(inputClass, "w-16 text-center")}
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className={button}
        aria-label={increaseLabel}
        aria-controls={id}
        disabled={n !== null && n >= max}
        onClick={() => step(1)}
      >
        <Plus aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

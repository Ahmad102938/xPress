"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { cn } from "@acurexpress/ui";

/**
 * UI-R1: free-text chips (for example languages). Enter or a comma turns what was typed into a chip; until then the
 * typed word already counts (it is the last value), so the form and any preview see it and Save includes it, and
 * nothing changes shape when the field loses focus (a click on Save never misses). Backspace in an empty field
 * removes the last chip. Suggestions come from a native datalist (no new rule: any text the form accepts stays
 * allowed). Validation stays with the form.
 */
export function ChipsInput({
  id,
  values,
  onChange,
  max,
  placeholder,
  removeLabel,
  suggestions = [],
  describedBy,
  invalid,
  fullPlaceholder,
}: {
  id: string;
  /** Every value, the word being typed last. */
  values: string[];
  onChange: (values: string[]) => void;
  max: number;
  placeholder: string;
  removeLabel: (value: string) => string;
  suggestions?: readonly string[];
  describedBy?: string;
  invalid?: boolean;
  /** C11: when set, no value is added past `max` and this shows in the field once it is full. */
  fullPlaceholder?: string;
}) {
  const [draft, setDraft] = useState("");
  /** Whether the typed word was added as the last value (not when it repeats a chip). */
  const [added, setAdded] = useState(false);
  const [seen, setSeen] = useState(values);
  const typed = draft.trim();
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const live = added && typed !== "" && values[values.length - 1] === typed;
  const chips = live ? values.slice(0, -1) : values;
  // Values changed from outside (Discard, a save): a stale typed word is dropped (React's "adjust state on prop
  // change" pattern, no effect).
  if (values !== seen) {
    setSeen(values);
    if (added && values[values.length - 1] !== typed) {
      setDraft("");
      setAdded(false);
    }
  }
  const capped = fullPlaceholder !== undefined;
  const withWord = (base: string[], word: string) =>
    word && !base.some((v) => same(v, word)) && !(capped && base.length >= max)
      ? [...base, word]
      : base;
  const full = capped && chips.length >= max;
  const type = (text: string) => {
    const parts = text.split(",");
    const rest = parts.pop() ?? "";
    let next = chips;
    for (const p of parts) next = withWord(next, p.trim());
    const word = rest.trim();
    const all = withWord(next, word);
    setDraft(rest.trimStart());
    setAdded(all.length > next.length);
    onChange(all);
  };
  const listId = `${id}-suggestions`;
  const remaining = suggestions.filter(
    (s) => !values.some((v) => v.toLowerCase() === s.toLowerCase()),
  );
  return (
    <div
      className={cn(
        "flex min-h-11 flex-wrap items-center gap-2 rounded-lg border bg-panel p-1.5 focus-within:ring-2 focus-within:ring-brand-blue",
        invalid ? "border-error" : "border-input",
      )}
    >
      {chips.map((v) => (
        <span
          key={v}
          className="inline-flex items-center gap-1 rounded-full bg-tint-blue py-0.5 pr-0.5 pl-3 text-sm font-medium text-deep-blue"
        >
          {v}
          <button
            type="button"
            // 32px circle with a 44px hit area (after:-inset-1.5).
            aria-label={removeLabel(v)}
            onClick={() => onChange(values.filter((x) => x !== v))}
            className="relative inline-flex size-8 items-center justify-center rounded-full after:absolute after:-inset-1.5 hover:bg-tint-blue-strong focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </span>
      ))}
      <input
        id={id}
        list={remaining.length ? listId : undefined}
        className="min-h-8 min-w-32 flex-1 bg-transparent px-2 text-sm text-ink outline-none placeholder:text-body"
        placeholder={full ? fullPlaceholder : chips.length < max ? placeholder : undefined}
        readOnly={full || undefined}
        value={draft}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            // The word is already a value; Enter only turns it into a chip.
            e.preventDefault();
            setDraft("");
            setAdded(false);
          } else if (e.key === "Backspace" && draft === "" && chips.length > 0) {
            onChange(chips.slice(0, -1));
          }
        }}
      />
      {remaining.length > 0 && (
        <datalist id={listId}>
          {remaining.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  );
}

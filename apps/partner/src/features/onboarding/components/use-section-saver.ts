"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PartnerSectionKey, PartnerType } from "@acurexpress/core";
import { saveSection, type OnboardingResult } from "../actions";

/**
 * One save queue per section (docs/specs/partner-t5-screens.md §7, R12): the next save waits for
 * the current one, a superseded pending save is dropped, so the newest values are written last.
 * Saves are debounced 1.5 s. Leaving the page with unsaved changes shows the browser prompt.
 */
export function useSectionSaver(applicationId: string, partnerType: PartnerType) {
  const queues = useRef(new Map<PartnerSectionKey, Promise<unknown>>());
  const latest = useRef(new Map<PartnerSectionKey, number>());
  const timers = useRef(new Map<PartnerSectionKey, ReturnType<typeof setTimeout>>());
  const [dirty, setDirty] = useState<Set<PartnerSectionKey>>(new Set());
  const [saving, setSaving] = useState(0);

  // A debounced save must never fire after the page has gone: the action belongs to this page.
  useEffect(() => {
    const live = timers.current;
    return () => {
      for (const timer of live.values()) clearTimeout(timer);
      live.clear();
    };
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.size > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const markDirty = useCallback((section: PartnerSectionKey) => {
    setDirty((current) => new Set(current).add(section));
  }, []);

  const saveNow = useCallback(
    (section: PartnerSectionKey, values: Record<string, unknown>): Promise<OnboardingResult> => {
      // A direct save replaces any debounced one for the same section.
      const timer = timers.current.get(section);
      if (timer) clearTimeout(timer);
      timers.current.delete(section);
      const version = (latest.current.get(section) ?? 0) + 1;
      latest.current.set(section, version);
      const previous = queues.current.get(section) ?? Promise.resolve();
      const run = previous.then(async (): Promise<OnboardingResult> => {
        if (latest.current.get(section) !== version) return { ok: true }; // superseded
        setSaving((n) => n + 1);
        try {
          const result = await saveSection({ applicationId, partnerType, section, values });
          if (result.ok && latest.current.get(section) === version) {
            setDirty((current) => {
              const next = new Set(current);
              next.delete(section);
              return next;
            });
          }
          if (!result.ok && result.error === "not_editable") window.location.reload();
          return result;
        } finally {
          setSaving((n) => n - 1);
        }
      });
      queues.current.set(
        section,
        run.catch(() => undefined),
      );
      return run;
    },
    [applicationId, partnerType],
  );

  const saveSoon = useCallback(
    (
      section: PartnerSectionKey,
      values: Record<string, unknown>,
      onResult: (r: OnboardingResult) => void,
    ) => {
      const existing = timers.current.get(section);
      if (existing) clearTimeout(existing);
      timers.current.set(
        section,
        setTimeout(() => void saveNow(section, values).then(onResult), 1500),
      );
    },
    [saveNow],
  );

  return { dirty, saving: saving > 0, markDirty, saveNow, saveSoon };
}

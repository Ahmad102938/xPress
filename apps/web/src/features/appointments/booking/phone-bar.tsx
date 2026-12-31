"use client";

import { useEffect, type ReactNode } from "react";
import { cn } from "@acurexpress/ui";

/**
 * Phones: the choice so far and the one primary button, always in reach. Takes the place of the site's bottom menu
 * while it shows (html[data-action-bar], read by MobileBottomNav; UI-P1 D3).
 */
export function PhoneBar({
  fee,
  when,
  whenClassName,
  children,
}: {
  fee: string;
  when: string;
  whenClassName?: string | undefined;
  children: ReactNode;
}) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.actionBar = "on";
    return () => {
      delete root.dataset.actionBar;
    };
  }, []);
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-line bg-panel px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:hidden">
      <p className="min-w-0 flex-1">
        <span className="block font-bold text-ink tabular-nums">{fee}</span>
        <span
          className={cn("block text-[13px] leading-[18px] text-body tabular-nums", whenClassName)}
        >
          {when}
        </span>
      </p>
      {children}
    </div>
  );
}

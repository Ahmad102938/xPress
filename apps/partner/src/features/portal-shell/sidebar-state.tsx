"use client";

import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, useContext, useState } from "react";
import { cn } from "@acurexpress/ui";
import { SIDEBAR_COOKIE, type SidebarPref } from "./sidebar-pref";

/**
 * Collapsible sidebar (md and up). "auto" keeps the responsive default (labels from 1280px, icon
 * rail below); "expanded" / "collapsed" is the partner's own choice, saved on this device in a
 * cookie so the server renders the same width on the next page (no layout shift).
 */
const SidebarContext = createContext<(pref: SidebarPref) => void>(() => {});

export function SidebarRoot({
  initial,
  children,
}: {
  initial: SidebarPref;
  children: React.ReactNode;
}) {
  const [pref, setPref] = useState<SidebarPref>(initial);
  const choose = (next: SidebarPref) => {
    setPref(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
  };
  return (
    <SidebarContext value={choose}>
      <div data-sidebar={pref}>{children}</div>
    </SidebarContext>
  );
}

/** Two buttons, one visible per state, so each carries a fixed label and aria-expanded. */
export function SidebarToggle() {
  const t = useTranslations("portal.shell");
  const choose = useContext(SidebarContext);
  const base =
    "min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-body hover:bg-page hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none";
  return (
    <div className="border-t border-line p-3">
      <button
        type="button"
        aria-expanded="true"
        onClick={() => choose("collapsed")}
        className={cn(base, "sb-open:flex hidden justify-start")}
      >
        <ChevronsLeft aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.75} />
        {t("collapseMenu")}
      </button>
      <button
        type="button"
        aria-expanded="false"
        aria-label={t("expandMenu")}
        title={t("expandMenu")}
        onClick={() => choose("expanded")}
        className={cn(base, "sb-open:hidden flex justify-center")}
      >
        <ChevronsRight aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.75} />
      </button>
    </div>
  );
}

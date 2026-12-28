"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@acurexpress/ui";
import { buttonClass } from "./card";

/**
 * UI-R1 (docs/specs/partner-ui-r1-doctor-profile.md §10): while a form has unsaved changes, closing or reloading
 * the tab shows the browser's own warning, and a click on an in-app link asks "Leave without saving?" first.
 * Leave follows the same link (client navigation as usual); Stay keeps the changes. Links that open elsewhere
 * (new tab, download, modifier keys, other sites) are left alone.
 */
export function LeaveGuard({ dirty }: { dirty: boolean }) {
  const t = useTranslations("portal.ui.leave");
  const [target, setTarget] = useState<HTMLAnchorElement | null>(null);
  /** Set just before following the link the person chose to leave by (also quiets the unload warning). */
  const allow = useRef(false);
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;
    const warn = (event: BeforeUnloadEvent) => {
      if (!leaving.current) event.preventDefault();
    };
    const click = (event: MouseEvent) => {
      if (allow.current) {
        allow.current = false;
        return;
      }
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (only the #fragment differs): nothing is lost.
      if (url.pathname === window.location.pathname && url.search === window.location.search)
        return;
      event.preventDefault();
      event.stopPropagation();
      setTarget(anchor);
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);

  return (
    <AlertDialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
      <AlertDialogContent>
        <AlertDialogTitle>{t("title")}</AlertDialogTitle>
        <AlertDialogDescription>{t("body")}</AlertDialogDescription>
        <div className="mt-3.5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end md:mt-5">
          <AlertDialogCancel className={buttonClass.outline}>{t("stay")}</AlertDialogCancel>
          <button
            type="button"
            className={buttonClass.danger}
            onClick={() => {
              const anchor = target;
              setTarget(null);
              if (!anchor) return;
              allow.current = true;
              leaving.current = true;
              anchor.click();
            }}
          >
            {t("leave")}
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

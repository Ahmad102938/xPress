"use client";

import { useEffect, useState } from "react";
import { Navigation, Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";

/**
 * UI-P1 D3: on phones, the clinic's main actions stay in reach once its own buttons have scrolled away. While the bar
 * shows, the site's bottom menu is hidden (html[data-action-bar], read by MobileBottomNav), so the two never stack;
 * it comes back at the footer, at the top, and when the page is left.
 */
export function ActionBar({
  afterId,
  withinId,
  tel,
  directions,
  hasDoctors,
}: {
  /** The bar shows once this element is above the screen... */
  afterId: string;
  /** ...and until this one has been read to its end. */
  withinId: string;
  tel: string | null;
  directions: string | null;
  hasDoctors: boolean;
}) {
  const t = useTranslations("directory");
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const update = () => {
      const after = document.getElementById(afterId)?.getBoundingClientRect();
      const within = document.getElementById(withinId)?.getBoundingClientRect();
      setShown(!!after && !!within && after.bottom < 0 && within.bottom > window.innerHeight * 0.6);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [afterId, withinId]);
  useEffect(() => {
    const root = document.documentElement;
    if (shown) root.dataset.actionBar = "on";
    return () => {
      delete root.dataset.actionBar;
    };
  }, [shown]);

  if (!shown || (!hasDoctors && !tel && !directions)) return null;
  const callOnly = !hasDoctors;
  return (
    <div
      role="group"
      aria-label={t("clinic.actions")}
      className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-line bg-panel px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:hidden"
    >
      {hasDoctors && (
        <Button asChild size="lg" className="flex-1">
          <a href="#doctors">{t("clinic.seeDoctors")}</a>
        </Button>
      )}
      {tel && (
        <Button
          asChild
          size="lg"
          variant={callOnly ? "primary" : "outline"}
          className={callOnly ? "flex-1" : "px-4"}
        >
          <a href={tel}>
            <Phone aria-hidden="true" />
            {t("call")}
          </a>
        </Button>
      )}
      {directions && (
        <Button asChild size="lg" variant="outline" className="px-4">
          <a
            href={directions}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("directions")}
          >
            <Navigation aria-hidden="true" />
          </a>
        </Button>
      )}
    </div>
  );
}

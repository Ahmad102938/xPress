"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";

/** Four lines, then "Read more". The whole text is always in the page; the button shows only when some is hidden. */
export function ReadMore({ text }: { text: string }) {
  const t = useTranslations("directory.doctor");
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);
  return (
    <>
      <p
        ref={ref}
        id="about-text"
        className={cn(
          "mt-2 max-w-[70ch] text-sm leading-[22px] whitespace-pre-line text-body md:text-base md:leading-7",
          !open && "line-clamp-4",
        )}
      >
        {text}
      </p>
      {(long || open) && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls="about-text"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
        >
          {open ? t("readLess") : t("readMore")}
        </button>
      )}
    </>
  );
}

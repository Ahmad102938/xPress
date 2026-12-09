"use client";

import { useRef } from "react";

/**
 * Focus return for dialogs opened from buttons that are not radix Triggers (row "View" buttons,
 * Edit buttons). onOpenAutoFocus runs before radix moves focus, so the opener is still active.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    },
    onCloseAutoFocus: (e: Event) => {
      if (opener.current?.isConnected) {
        e.preventDefault();
        opener.current.focus();
      }
    },
  };
}

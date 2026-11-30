"use client";

import { useTransition } from "react";
import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { signOut } from "../actions";
import { hardNavigate } from "@/lib/hard-navigate";

/**
 * Sign out: ends the session on the server, then a hard navigation to /login. `sidebar` is the
 * translucent button on the deep-blue navigation surfaces.
 */
export function SignOutButton({
  variant = "outline",
  className,
}: {
  variant?: "outline" | "onDark" | "sidebar";
  className?: string;
}) {
  const t = useTranslations("header");
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant={variant === "sidebar" ? "ghost" : variant}
      className={cn(
        "min-h-11 gap-2",
        variant === "sidebar" &&
          "w-full justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none",
        className,
      )}
      disabled={pending}
      aria-busy={pending || undefined}
      onClick={() =>
        start(async () => {
          await signOut();
          hardNavigate("/login");
        })
      }
    >
      <LogOut aria-hidden="true" className="size-4" />
      {t("signOut")}
    </Button>
  );
}

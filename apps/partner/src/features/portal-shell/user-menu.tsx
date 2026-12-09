"use client";

import { ChevronDown, LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@acurexpress/ui";
import { useSignOut } from "./use-sign-out";

/** Avatar menu: initials and name, and Sign out through the existing action. */
export function UserMenu({
  name,
  initials,
  compact = false,
}: {
  name: string;
  initials: string;
  compact?: boolean;
}) {
  const t = useTranslations("portal.shell");
  const signOut = useSignOut();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("account")}
        className="flex min-h-11 items-center gap-2 rounded-full p-0.5 pr-1 text-left focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none sm:pr-2"
      >
        <span
          aria-hidden="true"
          className="inline-flex size-8 items-center justify-center rounded-full bg-deep-blue text-xs font-bold text-white"
        >
          {initials || "·"}
        </span>
        {!compact && (
          <span className="hidden max-w-36 truncate text-sm font-semibold text-ink lg:block">
            {name}
          </span>
        )}
        {!compact && (
          <ChevronDown aria-hidden="true" className="hidden size-4 text-body lg:block" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {name && (
          <>
            <DropdownMenuLabel className="truncate font-normal text-body">
              {t("signedInAs", { name })}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem className="min-h-11 cursor-pointer gap-2" onSelect={signOut}>
          <LogOut aria-hidden="true" className="size-4" />
          {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

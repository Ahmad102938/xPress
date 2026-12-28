"use client";

import { useTranslations } from "next-intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@acurexpress/ui";
import { signOut } from "@/features/auth/actions";
import { useRouter } from "@/i18n/navigation";

/** Avatar menu with Sign out. Initials only; no name, contact or photo leaves the server here. */
export function AccountMenu({ initials }: { initials: string }) {
  const t = useTranslations("header");
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("accountMenu")}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-deep-blue font-semibold text-white focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        {initials || "·"}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          className="min-h-11"
          onSelect={async () => {
            await signOut();
            router.replace("/");
            router.refresh();
          }}
        >
          {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

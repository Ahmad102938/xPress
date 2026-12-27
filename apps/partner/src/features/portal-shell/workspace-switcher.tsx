"use client";

import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import type { ShellWorkspace } from "./types";
import { initialsOf } from "./types";
import { SoonPill } from "./ui/soon";
import { LogoImage } from "@/features/shop/logo-image";
import { workspaceTypeLabel } from "@/features/portal-shell/type-label";

/**
 * Business switcher (spec §6.3): the caller's real workspaces first, then "Add another business"
 * (Soon, O2), then the non-production design samples. Lists only what the server passed in.
 */
export function WorkspaceTile({ ws, size = "md" }: { ws: ShellWorkspace; size?: "sm" | "md" }) {
  const initials = initialsOf(ws.name) || "·";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg font-bold text-white",
        ws.sample ? "bg-slate" : "bg-brand-blue",
        size === "sm" ? "size-8 text-xs" : "size-9 text-sm",
      )}
    >
      {/* S-UI1c: the logo on a white ground (fixed size, so no shift when it falls back to the initials). */}
      <LogoImage
        url={ws.logoUrl ?? null}
        name={ws.name}
        className="size-full bg-white"
        fallback={initials}
      />
    </span>
  );
}

export function WorkspaceSwitcher({
  current,
  real,
  samples,
  variant,
}: {
  current: ShellWorkspace;
  real: ShellWorkspace[];
  samples: ShellWorkspace[];
  variant: "card" | "tile";
}) {
  const t = useTranslations("portal");
  const item = (ws: ShellWorkspace) => (
    <DropdownMenuItem key={ws.id} asChild className="min-h-11 cursor-pointer gap-3">
      <Link
        href={workspaceHref(ws.id, ws.type)}
        aria-current={ws.id === current.id ? "true" : undefined}
      >
        <WorkspaceTile ws={ws} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-ink">{ws.name}</span>
          <span className="block truncate text-xs text-body">
            {workspaceTypeLabel(t, ws)} · {ws.reference}
          </span>
        </span>
        {ws.id === current.id && (
          <Check aria-label={t("switcher.current")} className="size-4 text-brand-blue" />
        )}
      </Link>
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${t("switcher.label")}: ${current.name}`}
        // The full type (a doctor's consultation mode too) shows on hover and in the list.
        title={`${current.name} · ${workspaceTypeLabel(t, current)} · ${current.reference}`}
        className={cn(
          "flex items-center rounded-xl text-left focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none",
          variant === "card"
            ? "min-h-12 w-full gap-2.5 bg-white/[0.08] px-2.5 py-2 ring-1 ring-white/15 hover:bg-white/[0.12]"
            : "size-10 justify-center hover:bg-white/10",
        )}
      >
        <WorkspaceTile ws={current} />
        {variant === "card" && (
          <>
            {/* UI-R1: two compact lines, the name, then the reference. */}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm leading-5 font-semibold text-white">
                {current.name}
              </span>
              {/* The reference (its DOC-, CLN- or SHP- prefix names the type); the full type is in the title and list. */}
              <span className="block text-xs leading-4 tracking-wide text-white/70 tabular-nums">
                {current.reference}
              </span>
            </span>
            <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-white/60" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[min(20rem,calc(100vw-2rem))]">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs font-bold tracking-wide text-body uppercase">
            {t("switcher.yourBusinesses")}
          </DropdownMenuLabel>
          {real.map(item)}
          <DropdownMenuItem disabled className="min-h-11 gap-3">
            <span
              aria-hidden="true"
              className="inline-flex size-9 items-center justify-center rounded-lg border border-dashed border-line"
            >
              <Plus className="size-4" />
            </span>
            <span className="flex-1">{t("switcher.addAnother")}</span>
            <SoonPill />
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {samples.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs font-bold tracking-wide text-body uppercase">
                {t("switcher.samples")}
              </DropdownMenuLabel>
              {samples.map(item)}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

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
        ws.sample ? "bg-[#334155]" : "bg-deep-blue",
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
        className={cn(
          "flex items-center rounded-lg text-left focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
          variant === "card"
            ? "min-h-14 w-full gap-2.5 border border-line bg-panel p-2 hover:border-[#cbd5e1] hover:bg-tint-blue-soft"
            : "size-10 justify-center hover:bg-tint-blue",
        )}
      >
        <WorkspaceTile ws={current} />
        {variant === "card" && (
          <>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm leading-snug font-semibold break-words text-ink">
                {current.name}
              </span>
              <span className="block truncate text-xs text-body">
                {workspaceTypeLabel(t, current)} ·{" "}
                <span className="font-medium text-deep-blue">{current.reference}</span>
              </span>
            </span>
            <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-body" />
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

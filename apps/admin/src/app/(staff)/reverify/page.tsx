import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { maskEmail, sanitizeNextPath } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { KeyRound } from "lucide-react";
import { cn } from "@acurexpress/ui";
import { StaffShell } from "@/components/staff-shell";
import { card } from "@/lib/ui";
import { ReverifyPanel } from "@/features/auth/components/reverify-panel";
import { requireStaff } from "@/features/gate/require-staff";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reverify");
  return { title: t("metaTitle") };
}

export default async function ReverifyPage({ searchParams }: PageProps<"/reverify">) {
  const staff = await requireStaff();
  const t = await getTranslations("reverify");
  const { next } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return (
    <StaffShell staff={staff}>
      <div className={cn(card, "mx-auto max-w-md p-4 sm:p-8")}>
        <span
          aria-hidden="true"
          className="inline-flex size-14 items-center justify-center rounded-2xl bg-tint-blue text-brand-blue"
        >
          <KeyRound className="size-7" />
        </span>
        <h1 className="mt-3.5 text-2xl font-bold tracking-tight md:mt-5">{t("title")}</h1>
        <p className="mt-2 text-body">{t("body")}</p>
        <ReverifyPanel
          maskedEmail={maskEmail(data.user?.email ?? "")}
          next={sanitizeNextPath(typeof next === "string" ? next : "/", [])}
        />
      </div>
    </StaffShell>
  );
}

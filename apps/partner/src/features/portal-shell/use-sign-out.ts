"use client";

import { useCallback } from "react";
import { signOut } from "@/features/auth/actions";
import { useRouter } from "@/i18n/navigation";

/** The existing sign-out action, then back to the partner landing (same as AccountMenu). */
export function useSignOut(): () => Promise<void> {
  const router = useRouter();
  return useCallback(async () => {
    await signOut();
    router.replace("/");
    router.refresh();
  }, [router]);
}

import {
  Banknote,
  Building2,
  CalendarCheck,
  CalendarClock,
  CircleHelp,
  ClipboardList,
  Clock,
  BriefcaseMedical,
  IndianRupee,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  Stethoscope,
  Store,
  UserRound,
  Video,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type en from "@/i18n/messages/en.json";
import type { WorkspaceType } from "./types";

/**
 * The portal navigation: the only source for the desktop sidebar, the tablet rail, the mobile bottom
 * nav and the More sheet (docs/specs/partner-portal-seed1.md §8). A type never sees another type's
 * items; shared items (earnings, documents, settings, help) appear in every type.
 */
/** Nav keys are message keys (portal.nav.*, portal.navShort.* for the bottom bar). */
export type NavKey = Exclude<keyof (typeof en)["portal"]["nav"], "notifications">;
export type BottomKey = Exclude<keyof (typeof en)["portal"]["navShort"], "more">;

export type NavBadge = "newRequests" | "pendingDoctors" | "consultationsToday";

export interface NavItem {
  /** Message key under portal.nav (label) and portal.navShort (bottom-nav label). */
  key: NavKey;
  /** Path after /w/{id}, without leading slash. */
  segment: string;
  icon: LucideIcon;
  badge?: NavBadge;
  /** D3: staff roles later. Every item requires nothing in Seed 1. */
  requiredCapability?: string;
}

export interface NavConfig {
  items: readonly NavItem[];
  /** Four item keys; the fifth bottom slot is always "More". */
  bottom: readonly [BottomKey, BottomKey, BottomKey, BottomKey];
}

const SHARED: readonly NavItem[] = [
  { key: "earnings", segment: "earnings", icon: Banknote },
  { key: "documents", segment: "documents", icon: ShieldCheck },
  { key: "settings", segment: "settings", icon: Settings },
  { key: "help", segment: "help", icon: CircleHelp },
];

/** Shared routes reached from the top bar, not from the menu. */
export const UTILITY_SEGMENTS = ["notifications"] as const;

export const SHARED_SEGMENTS: readonly string[] = SHARED.map((item) => item.segment);

export const NAV: Record<WorkspaceType, NavConfig> = {
  shop: {
    items: [
      { key: "dashboard", segment: "shop", icon: LayoutDashboard },
      { key: "shopProfile", segment: "shop/profile", icon: Store },
      { key: "shopHours", segment: "shop/hours", icon: Clock },
      { key: "shopServices", segment: "shop/services", icon: BriefcaseMedical },
      { key: "shopRequests", segment: "shop/requests", icon: ClipboardList, badge: "newRequests" },
      ...SHARED,
    ],
    bottom: ["dashboard", "shopRequests", "shopProfile", "earnings"],
  },
  clinic: {
    items: [
      { key: "dashboard", segment: "clinic", icon: LayoutDashboard },
      { key: "clinicProfile", segment: "clinic/profile", icon: Building2 },
      // C2a: the clinic team (More sheet on phones).
      { key: "clinicTeam", segment: "clinic/team", icon: UsersRound },
      {
        key: "clinicDoctors",
        segment: "clinic/doctors",
        icon: Stethoscope,
        badge: "pendingDoctors",
      },
      { key: "clinicSchedule", segment: "clinic/schedule", icon: CalendarClock },
      { key: "clinicAppointments", segment: "clinic/appointments", icon: CalendarCheck },
      { key: "clinicServices", segment: "clinic/services", icon: BriefcaseMedical },
      ...SHARED,
    ],
    bottom: ["dashboard", "clinicAppointments", "clinicDoctors", "earnings"],
  },
  doctor: {
    items: [
      { key: "dashboard", segment: "doctor", icon: LayoutDashboard },
      { key: "doctorProfile", segment: "doctor/profile", icon: UserRound },
      { key: "doctorAvailability", segment: "doctor/availability", icon: CalendarClock },
      {
        key: "doctorConsultations",
        segment: "doctor/consultations",
        icon: Video,
        badge: "consultationsToday",
      },
      { key: "doctorFees", segment: "doctor/fees", icon: IndianRupee },
      { key: "doctorClinics", segment: "doctor/clinics", icon: Building2 },
      ...SHARED,
    ],
    bottom: ["dashboard", "doctorConsultations", "doctorAvailability", "earnings"],
  },
};

/** The item for a path after /w/{id} (longest matching segment wins), or null. */
export function activeItem(type: WorkspaceType, segment: string): NavItem | null {
  const path = segment.replace(/^\/+|\/+$/g, "");
  let best: NavItem | null = null;
  for (const item of NAV[type].items) {
    const hit = path === item.segment || path.startsWith(`${item.segment}/`);
    if (hit && (!best || item.segment.length > best.segment.length)) best = item;
  }
  return best;
}

export function bottomItems(type: WorkspaceType): (NavItem & { key: BottomKey })[] {
  const { items, bottom } = NAV[type];
  return bottom.map((key) => {
    const item = items.find((i) => i.key === key);
    if (!item) throw new Error(`bottom nav key ${key} missing for ${type}`);
    return { ...item, key };
  });
}

/** Items for the mobile More sheet: everything not in the bottom bar. */
export function moreItems(type: WorkspaceType): NavItem[] {
  const { items, bottom } = NAV[type];
  return items.filter((item) => !(bottom as readonly string[]).includes(item.key));
}

/** The path after /w/{id} from a locale-free pathname, or null when it is not a workspace path. */
export function workspaceSegment(pathname: string): { id: string; segment: string } | null {
  const match = /^\/w\/([^/]+)(?:\/(.*))?$/.exec(pathname.replace(/\/+$/, ""));
  if (!match) return null;
  return { id: match[1]!, segment: match[2] ?? "" };
}

export function workspaceHref(id: string, segment: string): string {
  return `/w/${encodeURIComponent(id)}${segment ? `/${segment}` : ""}`;
}

import { Building2, Stethoscope, Store, type LucideIcon } from "lucide-react";

export type LandingType = "shop" | "clinic" | "doctor";

/**
 * One colour per partner type, used by the hero and every section below it. White text on each
 * gradient and button is 4.5:1 or better; the icon and the name always say the type as well.
 */
export const TYPE_THEME: Record<
  LandingType,
  { icon: LucideIcon; gradient: string; accent: string; tile: string; button: string }
> = {
  shop: {
    icon: Store,
    gradient: "from-[#0b4d2a] via-[#12703a] to-brand-green",
    accent: "text-[#0b4d2a]",
    tile: "bg-tint-green text-green-ink",
    button: "bg-brand-green hover:bg-green-ink focus-visible:ring-brand-green",
  },
  clinic: {
    icon: Building2,
    gradient: "from-deep-blue via-[#0b3bc4] to-brand-blue",
    accent: "text-deep-blue",
    tile: "bg-tint-blue text-deep-blue",
    button: "bg-brand-blue hover:bg-deep-blue focus-visible:ring-brand-blue",
  },
  doctor: {
    icon: Stethoscope,
    gradient: "from-[#0b3a4a] via-[#0f5f6e] to-[#0f766e]",
    accent: "text-[#0b3a4a]",
    tile: "bg-tint-teal text-[#0b3a4a]",
    button: "bg-[#0f766e] hover:bg-[#0b3a4a] focus-visible:ring-[#0f766e]",
  },
};

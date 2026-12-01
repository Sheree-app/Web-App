import {
  Brush,
  Camera,
  Droplet,
  Flower2,
  Scissors,
  ShoppingBag,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import {
  Braids,
  Eyebrows,
  Lashes,
  Locs,
  Makeup,
  Pedicures,
  Piercings,
  Tattoos,
  WigInstalls,
} from "./category-icons";

/**
 * The spend tracker's categories (also used by looks and the beauty calendar):
 * the app's own categories from GET /v1/categories, same slugs, names and
 * order, plus Products and Other. A line icon and a colour each, so every
 * chart, row and share card reads the same. Slugs match the server's fixed
 * list (`SPEND_CATEGORIES` in sheree-backend src/spend/spend-summary.ts);
 * colours match the mobile app. They are mid-tones that sit well on both
 * themes and on the cream share card.
 */
export type SpendCategory = {
  slug: string;
  name: string;
  icon: LucideIcon;
  color: string;
};

export const SPEND_CATEGORIES: SpendCategory[] = [
  {
    slug: "wig-installs",
    name: "Wig installs",
    icon: WigInstalls,
    color: "#C98FB0",
  },
  { slug: "barbering", name: "Barbering", icon: Scissors, color: "#66727B" },
  { slug: "braids", name: "Braids", icon: Braids, color: "#B5647E" },
  { slug: "manicures", name: "Manicures", icon: Brush, color: "#EE9DB4" },
  { slug: "pedicures", name: "Pedicures", icon: Pedicures, color: "#F1AE94" },
  { slug: "makeup", name: "Makeup", icon: Makeup, color: "#DD7272" },
  { slug: "spa", name: "Spa (massage)", icon: Flower2, color: "#86B3C6" },
  { slug: "facials", name: "Facials", icon: Droplet, color: "#93B88A" },
  { slug: "lashes", name: "Lashes", icon: Lashes, color: "#7A6390" },
  { slug: "eyebrows", name: "Eyebrows", icon: Eyebrows, color: "#A9836D" },
  { slug: "tattoos", name: "Tattoos", icon: Tattoos, color: "#5E6E9E" },
  { slug: "piercings", name: "Piercings", icon: Piercings, color: "#D98C9D" },
  { slug: "locs", name: "Locs", icon: Locs, color: "#8C6A58" },
  { slug: "photography", name: "Photography", icon: Camera, color: "#6FA3A0" },
  { slug: "products", name: "Products", icon: ShoppingBag, color: "#E2B15E" },
  { slug: "other", name: "Other", icon: Sparkles, color: "#B9AEB2" },
];

const BY_SLUG = new Map(SPEND_CATEGORIES.map((c) => [c.slug, c]));

/** Slugs from the tracker's first list (cached data can still hold them). */
const LEGACY: Record<string, string> = {
  hair: "wig-installs",
  wigs: "wig-installs",
  nails: "manicures",
  pedicure: "pedicures",
  brows: "eyebrows",
  skincare: "facials",
  barber: "barbering",
};

/** Any slug the server returns, including categories not in the picker. */
export function spendCategory(slug: string, name?: string): SpendCategory {
  return (
    BY_SLUG.get(LEGACY[slug] ?? slug) ?? {
      slug,
      name: name ?? "Other",
      icon: Sparkles,
      color: "#B9AEB2",
    }
  );
}

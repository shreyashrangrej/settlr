import {
  Baby,
  BedDouble,
  BookOpen,
  Briefcase,
  Car,
  Coffee,
  Dumbbell,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Music,
  PawPrint,
  Pill,
  Plane,
  Receipt,
  Repeat,
  Shirt,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Tag,
  Ticket,
  Utensils,
  Wifi,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react'

import { categoryLabel } from '@settlr/shared/format'
import {
  isCategory,
  type Category,
  type CategoryIcon as CategoryIconName,
  type CustomCategory,
} from '@settlr/shared/schemas'
import { cn } from '#/lib/utils'

// Each category's icon and colour, the same wherever an expense is shown.
// The colours are Gr8r Studio's label hues (`--orange`, `--rose`, ... in
// styles.css), which each theme defines, so they're CSS variables here.
export const CATEGORY_STYLE: Record<Category, { icon: LucideIcon; color: string }> = {
  food: { icon: Utensils, color: 'var(--orange)' },
  groceries: { icon: ShoppingBag, color: 'var(--rose)' },
  transport: { icon: Car, color: 'var(--blue)' },
  lodging: { icon: BedDouble, color: 'var(--teal)' },
  rent: { icon: House, color: 'var(--green)' },
  utilities: { icon: Zap, color: 'var(--amber)' },
  subscriptions: { icon: Repeat, color: 'var(--blue)' },
  shopping: { icon: Shirt, color: 'var(--violet)' },
  health: { icon: HeartPulse, color: 'var(--red)' },
  education: { icon: GraduationCap, color: 'var(--teal)' },
  entertainment: { icon: Ticket, color: 'var(--violet)' },
  gifts: { icon: Gift, color: 'var(--rose)' },
  other: { icon: Receipt, color: 'var(--gray)' },
}

// The icons a custom category can have (CATEGORY_ICONS).
export const CUSTOM_ICONS: Record<CategoryIconName, LucideIcon> = {
  tag: Tag,
  house: House,
  repeat: Repeat,
  shirt: Shirt,
  'heart-pulse': HeartPulse,
  pill: Pill,
  'graduation-cap': GraduationCap,
  'book-open': BookOpen,
  gift: Gift,
  plane: Plane,
  car: Car,
  fuel: Fuel,
  coffee: Coffee,
  utensils: Utensils,
  'paw-print': PawPrint,
  baby: Baby,
  dumbbell: Dumbbell,
  briefcase: Briefcase,
  wrench: Wrench,
  smartphone: Smartphone,
  wifi: Wifi,
  music: Music,
  gamepad: Gamepad2,
  sparkles: Sparkles,
}

/** An expense's category: a built-in one, and maybe one of someone's own. */
export type CategoryRef = { category: string; customCategory?: CustomCategory | null }

/** The icon and colour to draw a category with. */
export function categoryStyle({ category, customCategory }: CategoryRef) {
  if (customCategory) {
    return {
      icon: CUSTOM_ICONS[customCategory.icon as CategoryIconName] ?? Tag,
      color: `var(--${customCategory.hue})`,
    }
  }
  return CATEGORY_STYLE[isCategory(category) ? category : 'other']
}

/** A category's name: a custom one's, or the built-in one's label. */
export function categoryName({ category, customCategory }: CategoryRef) {
  return customCategory?.name ?? categoryLabel(category)
}

/**
 * Gr8r's icon tint (its project icons): a 16% wash of the hue behind the
 * glyph in the hue itself (mixed toward the text colour in dark mode, see
 * `--tint-ink`). Opaque, so stacked tiles don't show through each other.
 */
export function labelTint(color: string): React.CSSProperties {
  return {
    color: `color-mix(in srgb, ${color} var(--tint-ink), var(--text))`,
    background: `color-mix(in srgb, ${color} 16%, var(--surface))`,
  }
}

/** Gr8r's avatar tint: a 17% wash with the initials mixed 55% toward the text. */
export function avatarTint(color: string): React.CSSProperties {
  return {
    color: `color-mix(in srgb, ${color} 55%, var(--text))`,
    background: `color-mix(in srgb, ${color} 17%, var(--surface))`,
  }
}

/** An icon in the small tile that starts a list row. */
export function IconTile({
  className,
  style,
  children,
}: {
  className?: string
  style?: React.CSSProperties
  children: React.ReactNode
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-7 shrink-0 place-items-center rounded-md bg-tile [&_svg]:size-3.5',
        className,
      )}
      style={style}
    >
      {children}
    </span>
  )
}

/** A category's icon in a small tile. */
export function CategoryIcon({
  category,
  customCategory,
  className,
}: CategoryRef & { className?: string }) {
  const { icon: Icon, color } = categoryStyle({ category, customCategory })
  return (
    <IconTile className={className} style={labelTint(color)}>
      <Icon />
    </IconTile>
  )
}

// Colours for things the user names (groups); picked from the id so a group
// keeps its colour everywhere. Drawn as a tint (`labelTint`), or as a dot.
const FILLS = [
  'var(--green)',
  'var(--rose)',
  'var(--amber)',
  'var(--blue)',
  'var(--violet)',
  'var(--orange)',
  'var(--teal)',
]

export function hashIndex(key: string, length: number) {
  let hash = 0
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0
  return hash % length
}

export function groupColor(id: string) {
  return FILLS[hashIndex(id, FILLS.length)]
}

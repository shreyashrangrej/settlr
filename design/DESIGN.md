# Settlr — design spec

Settlr is an app for splitting shared expenses: groups, balances, settling up, and an AI assistant that adds, edits and deletes expenses through chat.
The screens in `screens/` are static mockups for layout and content (the data in them is sample data); the look follows the design system below.

## Design system: Gr8r Studio (web), T3 Code (Android, for now)

The web app uses [Gr8r Studio](https://github.com/gr8rstudio/gr8r-studio)'s design system: its palette, type, shapes, spacing, component styles, shell and icons (the values come from its `src/styles/tokens.css`, `base.css`, `components.css`, `shell.css`, `panels.css` and `overlays.css`). The Android app still follows [T3 Code](https://github.com/pingdotgg/t3code)'s mobile system (below) until it's moved over. The mockups in `screens/` predate both: use them for **layout and content** (what goes on each screen, in what order), and this file for how things look. Where they disagree, this file wins.

## Screens

| File | What it is | Size |
|---|---|---|
| `screens/web-dashboard.html` | Main web dashboard | Responsive, designed at 1440 px wide |
| `screens/web-add-expense.html` | Add-expense dialog (form + split panel) | Responsive dialog, max 1080 px |
| `screens/web-assistant.html` | AI assistant: chats list, conversation, changes panel | Responsive, 3 columns at desktop |
| `screens/mobile-home.html` | Mobile home | 390 × 844 |
| `screens/mobile-add-expense.html` | Mobile add expense | 390 × 844 |
| `screens/mobile-assistant.html` | Mobile AI assistant | 390 × 844 |
| `screens/android/*.html` | Android app: home (and `home-light`), groups, group, add-expense, settle-up, friends, friend, personal, budget, assistant, notifications, sign-in | 412 × 915 |

The Android screens are the layout reference for `apps/mobile` (a flat bottom navigation bar with Home, Groups, Friends, Personal, Assistant; group initials on their colour tile).

## Colour

Light and dark are both full palettes (dark is redefined, not inverted). With no saved choice the theme follows the system. Separation comes from hairline borders and tone, not shadows: the page panel is a soft paper, cards sit on it a step lighter (pure white in light, a lifted charcoal in dark), and menus and dialogs a step lighter again in dark.

### Web (`apps/web/src/styles.css`)

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` (`background`) | `#f9f8f6` | `#161615` | The page panel, top bar on phones |
| `bg-page` (`page`) | `#f9f8f6` | `#161615` | Same as `bg`, for full-bleed screens |
| `bg-sidebar` | `#f1f0ec` | `#10100f` | Sidebar and its drawer; the frame's base |
| `surface` (`card`) | `#ffffff` | `#1c1c1b` | Cards, buttons and fields sit on it |
| `surface-pop` (`popover`) | `#ffffff` | `#222221` | Menus, popovers, dialogs |
| `surface-2` (`tile`, `muted`, `accent`) | `#f5f4f1` | `#252524` | Hover fills, inner tiles |
| `surface-3` (`raised`) | `#edece8` | `#2e2e2c` | Pressed fills, segmented track, skeletons |
| `sunken` | `#f6f5f2` | `#131312` | Recessed panels |
| `field` | `#ffffff` | `#191918` | Inputs (recessed into cards in dark) |
| `border` | `#e7e5e0` | `#2a2927` | Card, bar and table borders |
| `border-strong` (`input`) | `#d8d5ce` | `#3b3a37` | Input and outline-button borders |
| `divider` | `#efede9` | `#242422` | Row separators, menu separators |
| `text` | `#1b1a18` | `#edebe6` | Text |
| `muted` | `#55524c` | `#b4b1aa` | Descriptions, labels, idle nav text (Gr8r's text-2) |
| `faint` | `#6b6760` | `#99958e` | Hints, metadata, section headings (text-3) |
| `dim` | `#8d8981` | `#6f6c66` | Idle icons, separators (text-4) |
| `accent` (`primary`) | `#4a58d6` | `#939ef5` | Links, focus, selection, unread dots, checks and small marks. Swappable in Settings → Appearance: Gr8r's indigo (default), blue, violet, teal, rose, orange, graphite |
| `accent-fill` (`primary-fill`) | = accent | accent's light value 88% toward its dark one | The primary button's fill, always with a white label (graphite in dark: its light value with a dark label) |
| `accent-soft` (`primary-soft`) | accent at 10% | accent at 10% | Focus rings, the signed-in user's avatar |
| `accent-line` / `accent-surface` | accent 38% / 5% | same | Highlight cards |
| `owed` (`positive`) | `#1c7a4b` | `#5cc08a` | Money owed **to** the user |
| `owe` (`destructive`) | `#bf3a2c` | `#ec7e70` | Money the user **owes**, destructive actions |
| `warning` | `#8f5e0e` | `#dcaa48` | Warnings |
| `chart-1`…`chart-5` | accent, `#17a096`, `#e39a26`, `#e0588a`, `#8b67e6` | accent, then the teal, amber, rose and violet hues | Chart series with no meaning of their own (never money's green and red) |
| `overlay` (`modal-scrim`) | warm black 30% | black 60% | Behind dialogs and the drawer |

These are the **warm** base tone (Gr8r's paper and charcoal, the default). Settings → Appearance → Base tone (`data-tone`) swaps the neutrals for **neutral** (pure grey: `#f8f8f8` page / `#141414` in dark) or **cool** (slate: `#f7f8fa` / `#111318`), each with its own surfaces, borders and text steps at the same contrast; the accents, money colours and label hues stay. Every text step is at least 4.8:1 on every surface in every tone (dim, for icons, about 3:1).

Label hues (`--green`, `--amber`, `--red`, `--blue`, `--violet`, `--teal`, `--rose`, `--orange`, `--gray`) are Gr8r's, lighter in dark mode. Bars that stand for a category (the recap, Personal's and a group's "By category") take that category's hue (`--progress` on `Progress`); others are the accent. Categories, groups and avatars use them as tints: icon tiles are the hue at 16% over the surface with the glyph in the hue (mixed 72% toward the text in dark); avatars are the hue at 17% with the initials mixed 55% toward the text. Tinted badges are the colour at 10–12% with no border.

**Money rule:** green = owed to you, red = you owe. Always pair the colour with a word ("owes you", "you owe") or a sign (+/−) so it never relies on colour alone.

### Android (`apps/mobile/src/theme/tokens.ts`)

T3 Code's mobile palette: dark screen `#0A0A0A`, cards `#111111`, grouped cards `#1A1B1B`, borders `#191919`, text `#F5F5F5`, muted `#838383`, primary `#346BF1`, danger `#FF6467`; light screen `#FCFCFC`, cards white, borders `#E4E4E7`, text `#27272A`, muted `#6F6F79`, primary `#1B4ED8`, danger `#C10007`. Owed is emerald, as on the web.

## Typography

- Web: **Geist** for the UI and **Geist Mono** for codes and key hints (`next/font`), with Geist's `ss01` and `cv11` features (`--font-features`; Inter gets `cv11`, `ss01`, `ss03`, the others draw as designed). Settings → Appearance → Font offers Inter, Manrope, Plus Jakarta Sans, DM Sans, Figtree, IBM Plex Sans and the system font instead. Amounts are in the UI font with tabular figures (`tabular-nums`).
- Web sizes are Gr8r's, which override Tailwind's scale in `styles.css`: body and controls 13.5 px (`text-sm`; inputs are 16 px below `sm` so iOS doesn't zoom), buttons, tabs, badges and the breadcrumb 12.5 px (`text-ui`), descriptions and metadata 12 px (`text-xs`), counts and section headings 11 px (`text-2xs`). Card titles 13.5 px semibold, section and dialog titles 14.5 px (`text-base`), page titles 23 px (`text-2xl`, 19 px on phones) with −0.022em tracking. Stat values 22 px. The dashboard's hero balance stays 36–48 px.
- Android: **DM Sans** (400/500/600/700), T3 Code's mobile face; amounts use tabular figures. Sizes (T3's mobile roles): 11, 12, 13, 14, 16 (body), 18, 21 (screen title), 26, 30.
- Weights: **semibold (600) for headings and large figures**; medium (500) for buttons, labels, row titles, badges and the current nav item; 450 for idle nav items; regular for body. Sidebar section headings are Gr8r's uppercase 11 px semibold labels with 0.06em tracking; nothing else is uppercase.
- Currency: Indian digit grouping for INR (`₹1,860`, `₹42,000`). Use `−` (U+2212) for negatives.

## Shape and spacing

- Web radii: 4 px (kbd, small icon buttons), 5 px (badges, segments), 6 px (buttons, inputs, menu rows, tiles: `rounded-lg`), 10 px (cards, menus, popovers: `rounded-xl`), 12 px (dialogs: `rounded-2xl`); avatars and counts are round.
- Web controls: 30 px tall from `sm` (34 px below), small 26 px, extra-small 22 px, large 36 px; on touch screens every button has a 44 × 44 px hit area.
- Web spacing (4 px scale): pages centred at up to 1160 px with a 24 px gutter (16 px on phones), 16 px between the top bar and the page header (12 px on phones) and 20 px under it, 16 px between cards, 14 px inside them. Sidebar 252 px (52 px collapsed) with 30 px rows; top bar 46 px; table rows 40 px with a 34 px header.
- Shadows: none on cards; a 1 px soft shadow under outline buttons and the current sidebar item; a long soft drop that carries its own hairline under menus, popovers, dialogs and toasts.
- Frame: from `lg`, the frame around the page panel (sidebar, top bar, rim) is a solid, deep shade of the accent (`--frame-tint`: 7% of the accent into the sidebar colour in light, 10% in dark), so it follows the accent picked in Settings (`frame-art` in styles.css). Settings → Appearance → Frame → Match page (`data-frame="plain"`) gives it the page's own background instead, so the frame matches the panel. Sidebar hover and active fills are washes of the text colour so they sit on any tint.
- Motion: 140 ms colour transitions, `cubic-bezier(0.23, 1, 0.32, 1)` easing, popovers rise 4 px and scale from 97%, dialogs rise 8 px, buttons press to 97%. Gr8r's flow animations: pages rise 8 px into place on navigation (360 ms), cards rise in and table rows fade in, 30 ms apart, bars grow from the left, checks and counts pop on a spring (`cubic-bezier(0.34, 1.56, 0.64, 1)`), cards lift 2 px on hover, and the segmented control's fill slides between options. Switching light/dark wipes the new theme over the old in a circle growing from the control pressed (480 ms, a view transition clipped on the new snapshot, no cross-fade); accent and frame changes cross-fade (220 ms). Nothing animates layout (the sidebar's width snaps; the page panel reserves its scrollbar gutter), so nothing reflows mid-animation. All of it stops under reduced motion (system or Settings → Appearance).
- Android: buttons and chips are pills (48 px / 40 px tall), fields 16 px radius and 54 px tall, cards 20 px, 16 px screen gutter and 16 px between sections.

## Components

- **Shell:** the sidebar (`bg-sidebar`): the logo and name with a collapse button, Dashboard, Assistant and Notifications (an accent count pill), an "Expenses" section, a "Groups" section with a + button and each group as a tinted icon with its balance, and Help, Settings and the account row at the foot above a hairline. Rows are 30 px, muted, with dim icons; hover is the raised fill; the current page is the surface lifted by a hairline and a small shadow (light) or the raised fill (dark). From `lg` the shell is inset: the sidebar and the 46 px top bar form one L-shaped frame in the sidebar colour, which also rims the right and bottom of the window by 8 px, and the page sits in a rounded (10 px) panel with a hairline border below the bar. The panel scrolls on its own, so the bar stays in view and content stops at the panel's edge. The sidebar has no edge of its own. On phones the top bar sticks to the window with a hairline under it. The top bar has the breadcrumb on the content gutter (section / group or friend / page), then a sun/moon light/dark switch, the bell (an accent dot when unread), an outline **New** menu button and the avatar. Below `lg` the sidebar opens as a drawer from the top bar's menu button or **More**, and a flat bar of tabs (Home, Groups, Friends, Personal, More) runs along the bottom.
- **Page header:** the title, a muted line under it (or a faint eyebrow above), actions on the right with 6 px between them.
- **Buttons:** primary = the accent fill (`primary-fill`) with a white label, a faint top highlight and inner bottom edge, darkening toward the text colour on hover; outline (Gr8r's secondary) = surface with the strong border and a small shadow; ghost = muted text that fills on hover; secondary = the hover fill; "Settle" (`contrast`) = the text colour as a fill; destructive = red fill. Pressing scales to 97%.
- **Fields:** 6 px, strong border on the surface, the border darkening on hover; focus is an accent border with a 3 px accent-soft ring; errors are a red border with a red-soft ring. Checkboxes 15 px with a 1.5 px border.
- **Segmented control (`Tabs`):** the raised track with 2 px padding, 12 px medium segments, the active one the surface with a hairline and a small shadow. Underlined tabs (`variant="line"`): muted labels on a hairline, the current one in the text colour over a 2 px bar.
- **Badges:** 20 px, 5 px radius, 12 px medium; neutral is the hover fill with a hairline, tones are a 10–12% wash.
- **Menus, selects, popovers:** the solid surface on the long popover shadow, 10 px radius, 4 px padding, 30 px rows at 6 px radius with muted icons; uppercase 11 px group labels; separators run edge to edge.
- **Dialogs:** 12 px radius near the top of the screen (10% down), 16 px padding, a 14.5 px semibold title, the actions in a footer under a hairline; the scrim is a flat warm wash, no blur.
- **Cards:** 10 px radius, hairline border, surface fill, no shadow; 13.5 px semibold titles; links in the header 12 px medium muted.
- **Stats:** one bordered strip with hairlines between the figures: a 12.5 px muted label with a 14 px icon, the 22 px semibold value, a faint 12 px hint.
- **Tables:** a 34 px header row in 12 px medium muted text over a hairline, 40 px rows with divider lines.
- **Toasts:** inverted (the text colour as the fill), 8 px radius, 12.5 px text, the success or error icon in green or red.
- **Skeletons:** the raised fill with a lighter band sweeping across (1.3 s).
- **Empty states:** a bare 22 px dim glyph, a 14.5 px semibold title and a 12.5 px muted line, centred.
- **Icons:** [Lucide](https://lucide.dev) on both apps (`lucide-react`, `lucide-react-native`); on the web at Gr8r's 1.8 stroke, 16 px in nav rows, 14 px in buttons and inline.
- **Charts:** primary line with a 10% fill; spending donut uses the category colours.

## AI assistant behaviour (from the mockups)

- The assistant never changes data silently. Every add, edit or delete is shown as a card.
- **Add:** an expense card (title, category, group, date, payer, total), then a status line "Added · ₹620 each, 3 ways" with **Undo** and **Open**.
- **Edit:** a diff card showing old → new for every changed field (old value struck through), then "Applied" with **Undo**.
- **Delete:** it is never automatic. Show the matching entries, mark which one is kept and which is deleted, and wait for an explicit **Delete** or **Keep both**.
- The web layout has a "Changes in this chat" timeline (added / edited / pending) with per-item Undo, plus a "Balance impact" card showing before → after for the group and the overall net balance.
- Composer: suggested prompts, attach receipt, voice input, send. Footer: "Every change the assistant makes appears in Activity and can be undone."

## Data model implied by the screens

- **Group** (name, colour, icon, members, optional monthly/trip budget)
- **Expense** (description, category, amount, currency, date, group, paid_by, split_method: equal | exact | percent | shares, shares per member, note, receipt, recurring)
- **Settlement** (from, to, amount, method e.g. UPI or cash, date)
- **Balance** (derived per person and per group; age of the oldest unpaid item)
- **AssistantAction** (type: add | edit | delete, payload, diff, status: pending | applied | undone, timestamp)

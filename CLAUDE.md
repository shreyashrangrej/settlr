# CLAUDE.md

Settlr is an expense-splitting app built on Next.js 16 (App Router, React
19, Turbopack) with Convex as the backend and Better Auth for sign-in. It's
a Turborepo monorepo (pnpm workspaces): `apps/web` (the app, package
`web`), `apps/mobile` (the Android app, package `mobile`), `apps/docs` (the Fumadocs documentation site, package `docs`),
`packages/backend` (`@settlr/backend`, the `convex/` folder) and
`packages/shared` (`@settlr/shared`, code both sides use). See `README.md`
for the feature overview, and the docs (`apps/docs/content/docs`, live at
https://settlr-docs.vercel.app) for the details, including the per-route
rendering table in `development/web-app.mdx`.

## Commands

Use **pnpm** only (no npm/yarn lockfiles). Run these from the repo root;
Turborepo runs each in the workspaces that define it.

```bash
pnpm install
pnpm dev              # the web app, http://localhost:3000
pnpm dev:docs         # the docs, http://localhost:3001
pnpm dev:mobile       # the Android app in Expo Go (scan the QR code)
pnpm dev:convex       # push packages/backend/convex to the dev deployment on every change (run alongside dev)
pnpm typecheck        # every workspace (web/docs: next typegen && tsc --noEmit)
pnpm test             # backend tests (Vitest + convex-test), about a second
pnpm test:e2e         # browser tests (Playwright) against a throwaway local backend
pnpm build            # builds apps/web and apps/docs
pnpm start            # run the web app's production build
pnpm release:android patch   # release the Android app (or minor/major): bump, tag, push
```

One workspace: `pnpm --filter web build`, `pnpm --filter docs dev`. Run
the Convex CLI (`pnpm exec convex ...`) from `packages/backend`, where its
`.env.local` (`CONVEX_DEPLOYMENT`) is.

Before committing, run `pnpm typecheck && pnpm test && pnpm test:e2e &&
pnpm build`; don't push with a failing test. The build is also what enforces the
server/client boundaries (`server-only` imports, client functions called
from server components). There's no linter yet. When a change alters what the app does or how it's
built, update the matching page in `apps/docs/content/docs` too.

## Testing (required for every feature)

The user doesn't test changes by hand in a browser, so automated tests are
how a feature is shown to work. Every new feature or bug fix comes with:

- **Backend tests** in `packages/backend/convex/<module>.test.ts`
  (`convex-test`; helpers in `convex/test.setup.ts`: `setup()`,
  `as(t, 'Alice')`). Cover the rules, not only the happy path: the
  numbers (balances, splits, totals after edits and deletes), bad input
  refused, and someone else's data unreadable and unchangeable.
- **A browser test** of the feature's main flow in `apps/web/e2e/*.spec.ts`
  (Playwright; helpers in `e2e/fixtures.ts`: the `user` fixture is a signed-in
  new account, `otherUser` a second one, `createGroup`, `addExpense`). Find
  elements by role and label, scoped to `getByRole('main')` or the
  `dialog` (the top bar repeats some buttons).
- **For the Android app**: unit tests of its logic in
  `apps/mobile/src/lib/*.test.ts` and a browser test of the flow in
  `apps/mobile/e2e/*.spec.ts` (its web build at a phone's size; helpers in
  `apps/mobile/e2e/fixtures.ts`).

Run both and fix failures before pushing; when one fails, read the
screenshot and `error-context.md` in `apps/web/test-results/`. In the final
message, say which tests were added and that they pass. A bug fix gets a
test that fails without the fix. Docs: `development/testing.mdx`.

## Git workflow

Always push finished work to `main` on GitHub, unless the user says
otherwise for a given change. If you work on a feature branch, push it and
then fast-forward `main` to it (`git push origin HEAD:main`). Never
force-push `main`.

## Layout

Paths under `src/` below are in `apps/web`; `convex/` is
`packages/backend/convex`.

- `convex/`: the Convex backend, where all app data lives. `schema.ts`
  (friends, friendEntries, groups, groupExpenses, groupPayments,
  personalExpenses, familyMembers, creditCards, bankAccounts, assets, assetValues, receipts, groupInvites, budgets, notifications, profiles, activity,
  comments, trash, recurring, assistantChats/assistantMessages, inboxItems,
  usage),
  `friends.ts`, `groups.ts` (also invite/share links, members added by email
  (`groupInvites`, accepted from notifications), activity, comments,
  payment confirmation, archive, group budget; friend requests and group
  invites match addresses through `lib/emailKey.ts` and email the
  recipient, `notifyEmail.ts`),
  `personal.ts`, `budgets.ts`, `notifications.ts`, `receipts.ts` (queries
  and mutations; receipts are served by the `/receipt` http route through
  links signed per viewer and expense (`lib/sign.ts`), never raw storage
  URLs), `trash.ts` (deleted expenses, restorable for 30 days),
  `recurring.ts` (templates a daily cron in `crons.ts` turns into expenses),
  `usage.ts` (caps: 100 AI calls a day per user, 20 reminder emails a day
  (500 in all), 5 sign-in codes an hour per address, 100 uploads a day, 60
  comments an hour, 30 friend requests and 30 group invites a day, 500
  invite emails a day in all), `retention.ts` (daily purge
  of old notifications, handled inbox items and ended usage windows),
  `profiles.ts` (UPI id, weekly digest, inbox address), `categories.ts`
  (your own categories on top of the 13 built-in ones; each expense in one
  keeps `category: 'other'` plus a `customCategory` copy, which `sync`
  refreshes on rename and removes on delete; expense mutations take an
  optional `customCategoryId`, see `lib/categories.ts`), `imports.ts`
  (Splitwise), `exports.ts` (CSV rows), `chats.ts` (saved assistant chats),
  `search.ts` (`everything`: universal search over your friends, groups
  and expenses, through the `search_description` indexes; the web's Ctrl/⌘ K
  palette and the Android search screen read it),
  `billing.ts` (Settlr Pro through Dodo Payments: `checkout` and `portal`
  actions, the signed `/dodo/webhook` that alone turns Pro on and off,
  `plan` for the lightweight `usePlan()` subscription, `status` for `/pro`,
  and `grant` for complimentary Pro; `lib/plan.ts` has `isPro`,
  `requirePro` and the free limits; docs `development/billing.mdx`),
  `family.ts` (family members, Pro: the people you pay for; their
  expenses are personal expenses with `familyMemberId`, never split;
  `overview` and `member` read a month per member, `remove` untags their
  expenses in the background with `unlink`; `lib/family.ts` has
  `familyField`, the Pro check personal and recurring mutations use),
  `creditCards.ts` (cards with a statement and a due day; expenses you paid
  for point at one with `creditCardId`, kept to the payer by `paidWith` in
  `lib/creditCards.ts`, and `overview`/`statement`/`nextBills` add up each bill; the
  cycle math is `packages/shared/src/cards.ts`),
  `banks.ts` (bank accounts with a stored `balanceCents`; what you pay by
  UPI from one comes off it: expenses and payments you paid carry
  `bankAccountId` and `bankCents`, worked out by `paidFrom` in
  `lib/banks.ts`, and every mutation that writes or deletes such a row calls
  `moveBalances`),
  `assets.ts` (what you own, besides bank accounts, which its `overview`
  includes: each has the value last set and may move by itself at a yearly
  rate, worked out on read by `packages/shared/src/assets.ts`;
  `assetValues` keeps one value a month for the charts; web only so far),
  `inbox.ts` (forwarded emails, `/inbound-email` in `http.ts`), `scan.ts`
  (receipt photo → form fields), `fx.ts` (exchange rates), `digest.ts` and
  `notifyEmail.ts` (emails; the digest's signed `/unsubscribe` link), `expenses.ts` (`month`: every expense you're part of in
  a month, across groups, friends and personal, for `/expenses` and the
  dashboard's recent list), `assistant.ts` (the `/assistant` chat: an action that
  calls OpenRouter with tool calling, plus the internal queries its search
  and edit tools read through; the tools, in `lib/assistantTools.ts`, add, find
  and edit expenses, record settle-up payments, and create groups and
  friends; they write through the
  public mutations above as the caller (creating reloads the friends and
  groups the tools match names against, so one reply can create a group
  and add to it), and deleting is only offered, the user confirms it in
  the chat), `mcp.ts` (the same tools
  over MCP for Claude/ChatGPT: `handle` answers one JSON-RPC request as the
  caller, deleting is a real tool marked destructive; plus the connected
  apps for Settings), and `lib/` (`requireUser`, value checks in `input.ts`,
  balance math in `ledger.ts` (unequal splits: `groupExpenses.split.owed`,
  resolved by `groupSplit.ts` with the shared math in
  `packages/shared/src/split.ts`), settled history in `settled.ts` (the
  last time a ledger or group was square, in recording order; the lists'
  `settled: 'hide' | 'show'`), receipt attach/delete in `receipts.ts`, enum
  validators). `auth.ts` is the Better Auth instance
  (email OTP + Google, `@better-auth/expo` for the Android app with
  `settlr://` always trusted, plus Better Auth's `mcp` OAuth plugin and the
  `mcpBridge` plugin: it forces a consent step on every MCP authorization,
  rotates refresh tokens, and swaps an MCP access token for a Convex JWT at
  `/api/auth/mcp/convex-token`), `http.ts` mounts its routes, `convex.config.ts`
  mounts the `betterAuth` component and declares the typed deployment env
  vars. `convex/_generated/` is generated by `convex dev`; commit it.
  Import it from the web app as `@settlr/backend/convex/_generated/api`
  (and `.../dataModel` for types). `convex/` must not import from
  `apps/web`; code both sides need goes in `packages/shared`.
- `packages/backend/optimistic.ts` (`@settlr/backend/optimistic`, outside
  `convex/`, so it isn't deployed): `addPersonalExpense`,
  `addFriendExpense` and `addGroupExpense` for `withOptimisticUpdate`, which
  put a new expense in the lists on screen before Convex answers, in both
  apps; `isPending(id)` tells such a row, which can't be opened or edited
  until it's saved. When a query returns a new field for expense rows, or a
  mutation takes one, update it too: `convex/optimistic.test.ts` compares its
  rows with what's really saved.
- `packages/shared/src/`: `@settlr/shared`, TypeScript source used by the
  web app and Convex. `schemas.ts` (`@settlr/shared/schemas`: currencies,
  categories and the zod schemas shared by search params and forms, with
  the limits `convex/lib/input.ts` also checks), `format.ts`
  (`@settlr/shared/format`: money and date formatting), `split.ts`
  (`@settlr/shared/split`: split math), `search.ts` (`@settlr/shared/search`:
  search's word matching and highlighting), `token.ts` (`@settlr/shared/token`:
  `askForToken`, how both apps renew the Convex token: no connection isn't
  signed out), `csv.ts` (`@settlr/shared/csv`), `export.ts` (CSV exports'
  rows and file names), `splitwise.ts` (reads a Splitwise export), `upi.ts`
  (`upi://pay` links) and `pro.ts` (what Free and Pro include, prices, and
  `isProMessage`). The web app
  compiles it through `transpilePackages`; add new files to its `exports`.
- `apps/docs/`: the documentation site (Fumadocs on Next.js). Pages are
  MDX in `content/docs` (`guide/` for people using the app,
  `development/` for people working on it), ordered by each folder's
  `meta.json`; MDX components are registered in `components/mdx.tsx`.

- `apps/mobile/`: the Android app, Expo (SDK 58) with Expo Router, in
  the Tally design language of `design/android-redesign/` (its reference:
  violet on cool paper, Bricolage Grotesque figures, Manrope text, light
  and dark). `src/app/` routes: `(tabs)/` holds Home, Groups, Friends and
  Spending (the bar's middle + opens `add`, the amount-first Add expense
  sheet that also edits); pushed screens are `groups/new`,
  `groups/[groupId]` (+ `/balances`, `/edit`, `/insights`, `/activity`, `/trip` for trip and stay dates, `/wrapped`), `join/[token]` (an invite link; opened signed out it waits in `lib/links.ts`), `bill/new` and `bill/[token]` (a bill the table claims item by item), `friends/new`, `friends/[friendId]`,
  `expense` (any kind, by `kind`/`id`/`parent`), `receipt`, `settle` and `settled`,
  `notifications`, `profile`, `appearance`, `apps` (connected apps), `import`
  (Splitwise), `pro`, `budget`, `recurring`, `recap`, `inbox`, `trash`, `family/index`, `family/[memberId]`
  and the `family/new` sheet (Settlr Pro, from Spending's Family card; Add
  expense's For chip, `?for=<id>`), `cards/index`, `cards/[cardId]` and the
  `cards/new` sheet (credit cards and their bills, from Spending's Credit
  cards card; Add expense's Paid with sheet, `?card=<id>`), `banks/index`,
  `banks/[bankId]` and the `banks/new` sheet (bank accounts, from Spending's
  Bank accounts card; `?bank=<id>`; `useBankChoice` in
  `components/bank-choice.tsx`), `assistant` (`?prompt=` fills its
  box), `search` (universal search, from the search button on each tab;
  recent searches in prefs, `lib/search.ts`); signed out:
  `welcome`, `sign-in`, `verify`. `src/theme/` the Tally tokens
  (`useColors()` follows the phone unless Profile picks a theme),
  `src/components/` (`Text` picks the Manrope or Bricolage family per
  weight, since Android ignores `fontWeight` for custom fonts; `Button`,
  `Chip`, `Segmented`, `Card`, `Row`, `Avatar`, `Tile`, `Badge`, `Sheet`,
  `SheetPage` (Add expense and New group spring up over a scrim and slide
  down on Back), `ListScreen` (a `Screen` that ends in a long list, drawing
  only the rows around those on screen; use it for lists that can grow),
  `last-seen` (`useLastSeenQuery`: Home, Groups and Friends start from the
  last answers kept on the phone, `lib/last-seen.ts`), `ConvexAuthProvider`
  (signs Convex in, in place of Better Auth's own provider, with a new
  client for each session (`lib/convex.ts`; in components use `useConvex()`),
  so nothing of one account reaches the next; `lib/socket.ts`
  makes Convex's connections, which wait while a token is being fetched), `StatusBarScrim` (`Screen` paints it so content never
  scrolls under the see-through status bar), `ripple()`/`useRipple()`
  (Android's press ripple, on every pressable; `pressedStyle()` is the web
  fallback), `toast()`, `confirm()`, `FindSheet`/`FindChips` (find and sort, on every expense list),
  `usePlan()`/`ProBadge`/`pitchPro()` (`pro.tsx`: what a Pro feature shows on
  Free), `TabBar`, `Keypad`, `SlideToConfirm`, `icons`
  (Lucide via `lucide-react-native`)), `src/lib/` (unit-tested logic:
  `balances`, `expense-form`, `keypad`, `format`, `version`, `trip`, `bill`, `list`; `refused.ts` hands an expense the server
  refused back to the Add sheet; `prefs.ts` settings kept
  on the phone in secure storage; `convex.ts`; `auth-client.ts`, Better
  Auth's `expoClient`, session in `expo-secure-store`). The root layout
  guards routes with `Stack.Protected` on the session, so signing in or
  out needs no navigation; it also wraps the app in
  `react-native-keyboard-controller`'s `KeyboardProvider`, so use that
  library's `KeyboardAvoidingView` (inputs follow the keyboard smoothly),
  not React Native's. Imports use `@/` for its `src/`. It must keep
  running in Expo Go, so add packages with `npx expo install` and only use
  native modules Expo Go ships (motion is RN `Animated`). `.env.local` has
  `EXPO_PUBLIC_CONVEX_URL`, `EXPO_PUBLIC_CONVEX_SITE_URL` and
  `EXPO_PUBLIC_SITE_URL` (auth goes through the web app's origin, since
  Google returns there). Check with `pnpm --filter mobile typecheck`,
  `pnpm --filter mobile test` (Vitest, `src/lib/*.test.ts`), `pnpm --filter
  mobile e2e` (Playwright on its web build at phone size, against the e2e
  backend; use the `seen`/`button` helpers, since screens behind the front
  one stay in the page) and `pnpm --filter mobile export:android`
  (`--no-bytecode` on ARM); `pnpm build` doesn't build it, and release APKs
  are built and signed on Expo (EAS Build, the `release` profile in
  `eas.json`, which also has the app's URLs): `pnpm release:android
  patch|minor|major` (`scripts/release.mjs`) bumps `version` in `app.json`,
  commits, tags `vX.Y.Z`, pushes, waits for Expo's build and puts the APK on
  a GitHub release (`pnpm release:android build` retries only the build). It
  needs `gh` and Expo signed in (or `EXPO_TOKEN`). Expo keeps the private
  signing key; never replace it, or installed apps can't update. ARM only
  (`-PreactNativeArchitectures`; Intel is just emulators). The Actions
  workflow `android.yml` only makes debug-signed test APKs, by hand.
  `app.config.ts` works Android's `versionCode` out from `version`
  (`src/lib/version.ts`), so never set it by hand. Docs:
  `development/mobile-app.mdx`.
- `design/`: the design handoff the UI follows. `DESIGN.md` has the tokens
  and component notes; `screens/*.html` are static mockups (web dashboard,
  add-expense, assistant, and three mobile screens). Their data is sample
  data. UPI, reminders, upcoming bills, group budgets, exact/percent splits,
  saved chats and undo are built on the web and in the
  Android app. `android-redesign/` holds the Android app's Tally boards
  (`*.dc.html`, `settlr.css`) and the mockups of the screens added later
  (`missing-features.html`, and `assets.html`, which the app doesn't have yet).
- `src/app/`: the App Router. `layout.tsx` is the root document (reads the
  auth session, wraps with `<SessionProvider>`, and renders `<SignedInShell>`
  with `<Providers>` + `<AppShell>` when signed in, or `<SiteHeader>` +
  `<Toaster>` when signed out so anonymous routes don't load the Convex/Query
  clients), `page.tsx` the
  landing page (the hero beside `LoginForm`, in `AuthCard`: a borderless
  tray around a raised panel, with filled fields, shared by the name step
  in `name-form.tsx`; then the sections in
  `src/components/landing.tsx`: a still of a group page drawn with the
  tokens, the feature cards, the open-source section (the GitHub link,
  `REPO_URL` in `src/lib/site.ts`, and the setup commands) and the footer;
  it runs edge to edge with `-mx-(--gutter)`, on plain surfaces: no glows,
  gradients or dot grids). `(app)/` is the signed-in area: its layout redirects to `/`
  when signed out, and the dashboard, all expenses (`expenses/`), friends,
  groups, personal, budget, notifications and receipt viewer pages live
  under it. Each page is a
  server `page.tsx` that prefetches data and renders a client `view.tsx`
  beside it, without a `loading.tsx` (see Loading below). Route groups
  `(list)`, `(detail)` and `(expenses)` give sibling pages their own layout
  or `loading.tsx`. `api/auth/[...all]` proxies Better Auth to Convex; `api/health` is a
  liveness probe. `api/mcp` is the MCP server (stateless Streamable HTTP:
  swaps the bearer token for a Convex JWT, then calls `api.mcp.handle`),
  `.well-known/oauth-*` serve Better Auth's OAuth metadata from the site
  root, and `connect/` is where MCP clients send people to sign in
  (`LoginForm` with `next`) and approve the app.
- `src/server/`: server-only code (every file imports `server-only`).
  `auth.server.ts` (Better Auth's Next.js adapter: `handler`, `getToken`,
  `fetchAuthQuery`, and the per-request `getAuthSession()`) and
  `convex.server.ts` (`prefetchQuery`, `prefetchPublicQuery`, and
  `prefetchShell` for what the sidebar and top bar show) and `mcp.server.ts` (MCP token
  exchange, OAuth metadata proxy).
- `src/lib/`: isomorphic code: `types.ts`, `dashboard.ts` (the recent
  expenses args the dashboard's page and view share),
  `search.ts` (`parseSearch`, `searchHref`), `freshness.ts` (stamps each
  write in the `settlr_wrote` cookie, so `<Prefetched>` skips data the server
  read before it: the router keeps and preloads pages), `auth-events.ts`
  (signing out in one tab signs the others out), `preferences.ts`
  (localStorage; throws on the server), `theme.ts` (appearance; `applyTheme(choice, originOf(event))` wipes the
  new theme in as a circle from the control pressed) and
  `utils.ts` (shadcn's `cn`).
- `src/components/ui/`: shadcn/ui components built on **Base UI**
  (`@base-ui/react`, style `base-nova` in `components.json`), not Radix.
  Add more with `pnpm dlx shadcn@latest add <name>`.
- `src/components/`: app components. `page-header.tsx` (`PageHeader`,
  `SplitLayout`), `ledger.tsx` (`useAction` for mutations with toasts,
  `SignedAmount`, `BalanceText`, `PersonAvatar`), `form-fields.tsx`
  (`SelectField`, `CurrencySelect`, `AmountInput`,
  `DatePicker`), `receipts.tsx` (`ReceiptField` upload control,
  `ReceiptLink`), `edit-dialog.tsx` (edit a payment row in a dialog),
  `expense-list.tsx` (`ExpenseSection`, `ExpenseTable`, `ExpenseRow`,
  `RowActions`, `YourShare`: the expense list every section uses),
  `expense-page.tsx` (`ExpensePage`, the frame every expense page shares:
  stats strip, list and side cards; `PageIcon`), `form-dialog.tsx`
  (`FormDialog`: a header button that opens a form, e.g. Settle up) and
  `expense-filters.tsx` (`ExpenseFilters`, the shared search/category/
  who-paid/sort bar, and `useListSearch`, which updates the URL shallowly via
  `window.history.replaceState(null, '', href)` so filter changes stay client-side
  without triggering a full App Router RSC round-trip),
  `bank-accounts.tsx` (`AddBank`, `EditBank`, `BankBalance`, and
  `useBankChoice`, which bank a UPI payment came from, for every form with a
  `PaymentMethodChip`; the pages are `(app)/banks`),
  `assets.tsx` (the dialogs that add, edit, revalue, top up and sell an
  asset; the pages are `(app)/assets`), `value-chart.tsx` (`ValueChart`, a
  value over time as one line, with a tooltip),
  `personal-expenses.tsx` (the Personal page's stats, by-category card and
  rows, shared with each family member's page), `family.tsx`
  (`AddFamilyMember`, `EditFamilyMember`; the pages are `(app)/family`),
  `categories-dialog.tsx` (`CategoriesDialog`, "Your categories": add,
  rename, recolour and delete your own; opened from the expense dialog's
  category menu and the budget card; `useCustomCategories()`),
  `expense-dialog.tsx` (`ExpenseDialog`: adding or editing any expense,
  personal, friend or group, in one Gr8r-style modal with a balance
  preview; `RowActions` opens it with `edit={{ dialog }}`; it also holds the
  group split modes, the friend "by amount" split, another currency with a
  rate, tags, repeating and "Fill from receipt"), `search-palette.tsx`
  (`SearchPalette`, universal search as a Ctrl/⌘ K command palette, and the
  top bar's `SearchButton`), `comments.tsx`
  (`CommentsDialog`, a group expense's thread from its "⋯" menu), `notifications.tsx`
  (rows shared by the bell dropdown and the page), `month-nav.tsx`,
  `confirm-action.tsx` (destructive actions behind an alert dialog),
  `pro.tsx` (`usePlan()`, `ProBadge`, `UpgradeLink`, `ProAppearanceGuard`;
  the plan copy and prices are in `src/lib/pro.ts`, the page is `(app)/pro`;
  `useAction` toasts an Upgrade button for any "part of Settlr Pro" refusal),
  `account-menu.tsx` (account dropdown with the theme switch and sign-out),
  `app-shell.tsx` (the frame: the sidebar on wide screens, collapsible to
  an icon rail with Ctrl/⌘+B and remembered in the `settlr_sidebar` cookie
  that the root layout reads, so it renders at the right width; from `lg`
  the sidebar and the top bar form one frame in the sidebar colour (which
  also rims the right and bottom of the window), painted with `frame-art`
  (a solid deep shade of the chosen accent; sidebar
  hover and active fills are washes of the text colour, `bg-foreground/6`
  and `/10`, so they sit on any tint), and the page sits in a
  rounded inset panel below the bar that is the page's scroller (so
  `sticky` offsets like `top-4` and `scrollIntoView` work against it, not
  the window; on phones the window scrolls and the top bar sticks, so
  anchors there need `scroll-mt-15`); the top bar, with
  no bottom border, has the breadcrumb, light/dark switch (`ThemeToggle`),
  bell, "New" menu and account on
  every width;
  below `lg` the sidebar is a drawer and a tab bar runs along the bottom;
  `site-header.tsx` is the signed-out top bar: no border, see-through at
  the top of the page and frosted once it scrolls), `app-nav.tsx` (the
  list of sections), `add-menu.tsx` ("Add expense" menu), `brand.tsx`
  (`LogoMark`, the `Wordmark` "Settlr by EntApex" with the maker's name
  smaller, `Logo` both together, `GitHubMark`), `robot-icon.ts` (`RobotIcon`, the AI Assistant's icon: a Lucide
  icon made with `createLucideIcon`, whose `.robot-eye`s can blink), `category.tsx` (category icons and colours, `categoryStyle`/`categoryName`/`CategoryIcon`
  take a built-in category plus an optional `customCategory`, `groupColor`),
  `group-tile.tsx`, `stat-card.tsx`. Framework glue:
  `providers.tsx` (Convex + TanStack Query clients, one set per tab outside
  React state; the live connection signs in with the page's own token, once),
  `session-provider.tsx`
  (`useSession()`), `public-providers.tsx` (unauthenticated Convex + Query
  providers for SSR public routes `/pay`, `/share`, `/bill`),
  `prefetched.tsx` (`<Prefetched>`, seeds empty TanStack Query cache entries
  synchronously during render so SSR and hydration match without clobbering
  live WebSocket updates; `<PrefetchedPromise>` for the shell's, still on
  their way), `client-only.tsx` (`<ClientOnly>`),
  `nav-link.tsx` (`<NavLink>`, sets `data-status="active"`),
  `navigation-progress.tsx` (the top progress bar, `useAppRouter()`;
  it also runs while a skeleton renders `<NavigationPending />`; it creeps by
  moving its element, never through React state, which would restart the page
  rendering behind it),
  `route-transition.tsx` (the page rises in when you move to another page;
  a group's or friend's sub-pages count as one page, so their shared header
  doesn't jump).
- `src/styles.css`: design tokens from `design/DESIGN.md`, which is Gr8r
  Studio's design system (`--bg`, `--surface`, `--accent`, `--owed`,
  `--owe`, the label hues `--green` ... `--gray`, ...), mapped to shadcn
  color names in `@theme inline` plus the design's own (`tile`, `raised`,
  `sunken`, `field`, `divider`, `faint`, `dim`, `highlight`,
  `primary-soft`, `primary-fill` (the primary button's fill, deeper than
  the pastel `primary` in dark so its label stays white), `chart-1`…`5`
  (chart series that aren't money: never use `positive`/`destructive` for
  a neutral series), `contrast`, `segment`, `track`, `positive`, `warning`;
  the page panel (`background`) is a step darker than `card` in both
  themes, and popovers/dialogs (`surface-pop`) a step lighter in dark;
  `--accent` comes from `--acc-l`/`--acc-d`, swapped by `data-accent` on
  `<html>`: Gr8r's accents plus orange, picked in Settings → Appearance with
  the theme, the base tone (`data-tone`: warm by default, neutral or cool
  neutrals, each a full light and dark set),
  the font (`data-font` swaps `--font`; Pro fonts are self-hosted in
  `public/fonts/` and loaded on demand by `src/lib/theme.ts`), the frame (`data-frame="plain"` makes `frame-art` match the page instead
  of taking the accent) and motion, all in `src/lib/theme.ts`),
  Gr8r's type scale (it overrides Tailwind's: `text-sm` is 13.5px, `text-ui`
  12.5px, `text-base` 14.5px, `text-2xl` 23px), its radii, the floating
  surfaces (`popover-panel`, `modal-panel`, `modal-scrim`), the
  `skeleton-shimmer`, `kbd`, `stagger` and `frame-art` utilities, Gr8r's motion
  (`animate-rise-in`, `animate-fade-in`, `animate-grow-x`, `animate-pop`,
  `ease-out-quint`, `ease-spring`; reduced motion, from the system or
  `data-motion="reduce"`, cuts them all to 1ms). Use
  the tokens, not hex values; category, group and avatar colours are the
  label hues, drawn with `labelTint`/`avatarTint` from `category.tsx`.
- Auth on the web side: `src/lib/auth-client.ts` (browser client and the
  sign-in actions), `src/server/auth.server.ts` (proxy handler, token and
  session) and `src/app/api/auth/[...all]/route.ts` (forwards `/api/auth/*`
  to Convex). The root layout reads the session on the server and hands it
  to `<Providers>`, so client components get the user from `useSession()`.
- `src/app/error.tsx` and `not-found.tsx`: the error and 404 states.

## Conventions

- **Server vs client components**: files under `src/app` are server
  components unless they start with `'use client'`; `view.tsx`, most of
  `src/components` and the Base UI parts of `components/ui` are client
  components. A server component may render client components but can't
  call functions exported from a `'use client'` module (e.g.
  `buttonVariants()`: it fails at request time), so keep server components
  to data loading and composition. Server-only code lives in `src/server/`
  and imports `server-only`.
- **Data** goes through Convex, not server actions. A server `page.tsx`
  (or layout) prefetches with `await prefetchQuery(api.x.y, args)` and
  wraps its view in `<Prefetched queries={[result.entry]}>`; the view reads
  with `useSuspenseQuery(convexQuery(api.x.y, args))` (or `useQuery` with
  `placeholderData: keepPreviousData` on shallow-filtered lists), which in the browser
  becomes a live subscription, so don't call `router.refresh()` after
  mutations (`useConvexMutation`). Pass the args in the same key order on
  both sides: Convex hashes query keys with `JSON.stringify`. Queries that
  take an id from the URL accept a string, `normalizeId` it and return
  `null` for missing or foreign rows; the page turns that into
  `notFound()`. Dynamic titles use `generateMetadata`, which can call
  `prefetchQuery` too (it's cached per request).
- **Session**: `getAuthSession()` on the server (cached per request),
  `useSession()` in client components. Layouts don't re-render on client
  navigation, so anything that changes who is signed in or their profile
  must call `router.refresh()` (sign-in pushes to `/dashboard` then
  refreshes; sign-out does a full page load to `/` so nothing of the
  account stays in memory).
- **Navigation**: `next/link` with string hrefs, `<NavLink>` for links that
  show the current page, `useAppRouter()` (from `navigation-progress.tsx`)
  instead of `useRouter()` for programmatic navigation so the progress bar
  shows. `useParams()` works in client components; pages pass params and
  parsed search params down as props.
- **Search params** are parsed on the server with
  `parseSearch(zodSchema, await searchParams)`; the schemas use
  `.default(x).catch(x)` on every field (and `z.coerce` for numbers), so bad
  URLs fall back instead of throwing. Build URLs with `searchHref(pathname,
  values, defaults)`, which leaves defaults out.
- **Money** is stored as integer minor units (`amountCents`), never floats.
  All currencies in `CURRENCIES` have 2 decimals.
- **Hydration safety**: SSR-rendered routes format with the fixed `en-US`
  locale and UTC (`@settlr/shared/format`). Anything that depends on the viewer's
  locale, time zone, clock or browser storage goes inside `<ClientOnly>`
  (the page can still prefetch its data) or in a `useEffect`. Values like
  "this month" and "today" are computed in the server page and passed down. For the viewer's locale use
  `new Intl.NumberFormat().resolvedOptions().locale`, not
  `navigator.language`, which can be an invalid tag such as `en-US@posix`.
- **Design**: the web app follows Gr8r Studio's design system
  (github.com/gr8rstudio/gr8r-studio, see `design/DESIGN.md`): warm paper
  neutrals in light and warm charcoal in dark (it follows the system
  until the viewer picks one), an indigo `primary`, Geist and Geist Mono,
  Lucide icons at a 1.8 stroke. Money is green (`positive`, owed to you)
  or red (`destructive`, you owe), always with a word or a sign beside it,
  in the UI font with `tabular-nums` (no monospace), via `SignedAmount`
  where it has a direction. Semibold only for headings and big figures;
  `font-medium` for buttons, labels, row titles and badges; descriptions
  `text-xs text-muted-foreground`. Cards are `rounded-xl border bg-card`
  (10px, no shadow) with `p-3.5`, titles `text-sm font-semibold`; inner
  tiles and controls `rounded-lg` (6px), badges `rounded-md` (5px);
  menus, selects and popovers use `popover-panel`, dialogs `modal-panel`.
  Controls are `h-7.5` (30px) from `sm` (`h-8.5` below): don't override
  their heights. Sidebar section labels are Gr8r's uppercase `text-2xs`
  headings. `Tabs` is the segmented control (`variant="line"` for
  underlined tabs); `Button`'s `outline` is Gr8r's secondary button, it
  has a `contrast` variant (the "Settle" button) and `destructive` is a
  solid red confirm.
- **Styling**: use shadcn components and Tailwind utilities (no new
  hand-written CSS). Base UI uses a `render` prop, not `asChild`: e.g.
  `<Item render={<Link href="..." />}>` or `<DropdownMenuTrigger
  render={<Button />}>`. For a link that looks like a button, put
  `buttonVariants(...)` on a `<Link>`. Confirm destructive actions with
  `ConfirmAction`, not `window.confirm`, and report success with
  `useAction(fn, { success: '...' })` (a sonner toast).
- **Layout**: pages are centred at up to 1160px beside the sidebar
  (padding `px-4 sm:px-6`, Gr8r's gutter, set by `AppShell`), with 16px
  (`gap-4`) between cards and 20px under the page header. Rows of cards are `flex flex-wrap` with
  `flex-[grow_1_basis]` so they stack on narrow screens. The dashboard is
  two independent columns from `xl` (so no card stretches to match a
  neighbour); below that the column wrappers are `contents` and
  `max-xl:order-*` sets the single-column order.
  Summary figures go in a `StatGrid` of `StatCard`s
  (`src/components/stat-card.tsx`), lists of records are tables whose extra
  columns appear on wider screens (`hidden md:table-cell`, with the details
  folded into the first cell below that); expense lists get this from
  `ExpenseTable`/`ExpenseRow` (by the table's own width, a container
  query, since the dashboard shows it in a narrow column), so build new
  ones on those. Expense pages
  (a group, a friend, personal, all expenses) share one shape: `PageHeader`
  with a `PageIcon` or avatar, outline secondary buttons and a primary "Add
  expense", then `ExpensePage` (stats strip, then the list beside the side
  cards, whose top lines up with the list's card, not its filter toolbar:
  `SplitLayout` offsets the aside when the content has the
  `data-slot="expense-toolbar"` bar). Their forms open from header buttons
  in a dialog (`ExpenseDialog` for expenses, `FormDialog` for the rest), not side cards, and other views of the same thing (a
  group's Insights) are header buttons too, not tab rows. Every
  `ExpenseTable` has the same columns at the same widths: Description,
  Date, two middle columns (`columns={['Paid by', 'Split']}`, or
  `['Where', 'Paid by']` across sources), Amount and the "⋯" menu. Tables follow
  Gr8r's members table: they run edge to edge inside their card (no padded
  `CardContent` around them; `ui/table.tsx` puts the first and last
  columns on the card's 14px gutter), any filter bar sits above the card
  (`ExpenseSection` does both), and row actions are one "⋯" menu
  (`RowActions`). Tables are `table-fixed`: the short columns get fixed
  widths (`w-28` date, `w-32 sm:w-40` amount, so "Your share" fits under it, `w-12` actions) and the first column
  takes the rest, with an icon tile (e.g. `CategoryIcon`) or avatar and a
  faint second line (see the group, personal and budget tables). Rows
  have no hover fill. Collections of things (friends,
  groups) are card grids with `repeat(auto-fill,minmax(…,1fr))`, and forms
  get a max width. `SplitLayout` gives a page a main area and a 22rem
  sidebar from 1400px (below that the column beside the app sidebar is too
  narrow, so it stacks). Viewport breakpoints see the whole window, not the
  content column, which is about 260px narrower on `lg` and up (the 252px
  sidebar and the rim; about 60px with the sidebar collapsed) and at most
  1160px wide.
- **Loading**: signed-in pages have no `loading.tsx`: the page you're on
  stays, with the progress bar (`navigation-progress.tsx`, started by link
  clicks and `useAppRouter()`), until the next is ready. That's quicker than
  a skeleton (React keeps one up for at least 0.3 s) and keeps real 404s, but
  every `useSuspenseQuery` in a view must be prefetched by its page. Only
  `/assistant`, `/recap`, receipts, and a group's insights and wrapped have a
  `loading.tsx`. The router keeps pages for 5 minutes and loads the main
  sections ahead (`staleTimes`, `WarmSections` in `app-shell.tsx`); a new
  main section goes in `WARM_SECTIONS`. Nested pages pass `back={{ fallback: '/path', label }}` to
  `PageHeader` for a back button (phones only; wider screens use the top
  bar's breadcrumb, which `app-shell.tsx` builds from the path).
- Dark mode is the `.dark` class on `<html>` (set before paint by the inline
  script in `src/app/layout.tsx`: the viewer's saved choice, otherwise the
  system setting), not `prefers-color-scheme`, so style dark variants
  with `.dark` / `dark:`. Theme-dependent markup must render the same on the
  server, e.g. render both icons and hide one with `dark:hidden`.
  Element-level CSS rules go in `@layer base`, or they override Tailwind
  utilities.
- Imports in `apps/web` use the `#/` alias for its `src/` (e.g.
  `#/lib/search`); shared code is `@settlr/shared/schemas` and
  `@settlr/shared/format`.

## Gotchas

- Convex deployment env vars (`pnpm exec convex env list`, `--prod` for
  production): `SITE_URL` (the app origin: https://settlr.entapex.com on
  production, http://localhost:3000 on dev),
  `TRUSTED_ORIGINS` (other origins allowed to sign in, comma-separated,
  `*` patterns allowed; production has the old `settlr-woad.vercel.app`
  alias, which APKs before the domain move still call; dev has `exp://`
  and `https://settlr-*-shreyashrangrejs-projects.vercel.app` for Vercel
  previews: email codes work there, but Google sign-in returns to
  `SITE_URL`, and `exp://` lets
  Expo Go sign in), `BETTER_AUTH_SECRET`, and optional
  `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (Google sign-in is off until
  both are set) and `RESEND_API_KEY`/`AUTH_EMAIL_FROM`. Without a Resend
  key, sign-in codes are only logged: read them with
  `pnpm exec convex logs`. The assistant needs `OPENROUTER_API_KEY` and
  `OPENROUTER_MODEL` (an OpenRouter model slug that supports tool calling);
  without them `/assistant` says it isn't set up. Settlr Pro checkout needs
  `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`,
  `DODO_PAYMENTS_ENVIRONMENT` (test_mode unless `live_mode`) and
  `DODO_PRODUCT_PRO_MONTHLY`/`_YEARLY` (`packages/backend/scripts/dodo-setup.mjs`
  makes the products and webhook); browser tests give Pro with `givePro(email)`
  from `e2e/admin.ts`. Receipt scanning uses
  `OPENROUTER_VISION_MODEL` (falls back to `OPENROUTER_MODEL`); the email
  inbox needs `INBOUND_EMAIL_DOMAIN` and `INBOUND_EMAIL_SECRET`. Set values
  with the `NAME=value` form.
- MCP OAuth: the issuer is `SITE_URL`, so test MCP clients against that
  origin. The token exchange calls the Convex plugin's `getToken` endpoint
  with a stand-in session (`mcpBridge` in `convex/auth.ts`), which leans on
  Better Auth internals; recheck it when upgrading `better-auth`.
- `better-auth` (and `@better-auth/expo`) is pinned to the exact version
  `@convex-dev/better-auth` is built against (1.6.15). Newer 1.6.x releases break the
  `ConvexBetterAuthProvider` types. Upgrade the two together.
- To call Convex functions from the CLI as a test user, run the CLI with
  node from `packages/backend`, not `pnpm exec` (cmd.exe mangles the JSON
  on Windows): `node node_modules/convex/bin/main.js run --identity '{"tokenIdentifier":"test|u1","name":"Test"}' friends:list '{}'`.
- To sign in locally without a real inbox, request a code for
  `delivered@resend.dev` (Resend's test address) and read it with
  `pnpm exec convex data --component betterAuth verification`.
- `apps/web/.env.local` needs `NEXT_PUBLIC_CONVEX_URL` and
  `NEXT_PUBLIC_CONVEX_SITE_URL` (the `.convex.site` URL);
  `packages/backend/.env.local` has `CONVEX_DEPLOYMENT` for the CLI.
  `ANDROID_CERT_SHA256` (Vercel, production) is the release
  key's fingerprint that `/.well-known/assetlinks.json` lists so Android opens
  join and bill links in the app; never the public debug key's.
  `convex dev` there doesn't write the web app's file, so copy the URLs. `NEXT_PUBLIC_*`
  values are inlined at build time, so rebuild after changing them.
- The few pages with a `loading.tsx` stream: the status is sent before the
  page finishes, so a `notFound()` there still responds 200 (with the
  not-found UI and a `noindex` tag). The others respond 404.
- Vercel runs the web app's functions in Sydney (`regions` in
  `apps/web/vercel.json`), next to the production Convex deployment. Moving
  one means moving both.
- Deployment: the Vercel project `settlr` (Root Directory `apps/web`) has
  two environments, each with its own `CONVEX_DEPLOY_KEY` and
  `NEXT_PUBLIC_CONVEX_SITE_URL`. **Production** (every push to `main`,
  https://settlr.entapex.com) uses the production Convex deployment;
  **Preview** (every other branch) and local dev use the dev deployment.
  The build (`buildCommand` in `apps/web/vercel.json`) runs `convex deploy`
  in `packages/backend` with that key, so `convex/` is pushed to the
  matching deployment before `next build` runs in `apps/web`; a push to
  `main` updates the production backend, and a preview build overwrites
  whatever `pnpm dev:convex` pushed to dev. The Android release's
  `EXPO_PUBLIC_*` Actions variables point at production. The docs deploy as the
  separate Vercel project `settlr-docs` (Root Directory `apps/docs`,
  https://settlr-docs.vercel.app), also on every push to `main`. The web
  app links to them through `DOCS_URL` in `src/lib/site.ts`
  (`NEXT_PUBLIC_DOCS_URL` overrides it).
  `transpilePackages` in `apps/web/next.config.ts` compiles
  `@convex-dev/better-auth`, `@settlr/shared` and `@settlr/backend`.
- `ui.shadcn.com` may be blocked in sandboxed environments. The registry
  sources are on GitHub (`apps/v4/registry/bases/base/ui/*.tsx`, with the
  nova style's `cn-*` classes in `apps/v4/registry/styles/style-nova.css`);
  `calendar.tsx` and `popover.tsx` were added from there by hand.
- `components.json` has `"rsc": true`, so `shadcn add` puts `'use client'`
  on components that need it; check hand-copied ones do too.
- Run `shadcn add` in `apps/web`. It writes `import { cn } from "cn"` and installs an unrelated npm
  package named `cn`. After adding components, change the import to
  `#/lib/utils` and run `pnpm remove cn`. It may also add `next-themes`
  (for sonner); this app's toaster follows the `.dark` class instead, so
  remove it. Don't re-run `shadcn init`: it would overwrite the theme in
  `styles.css`. The `data-horizontal`/`data-vertical` variants that init
  would add are defined there by hand.
- Browser tests (`apps/web/e2e/server.mjs`) run the open-source Convex
  backend binary (pinned `BACKEND_VERSION`, downloaded once into
  `apps/web/e2e/.state`) on ports 3310/3311 and the app on 3100
  (`E2E_WEB_PORT` moves it when another project has that port), built into
  `.next-e2e` (`distDir` comes from `NEXT_DIST_DIR`; Next adds that folder to
  `tsconfig.json`'s `include`, which is expected). A running test server is
  reused (`pnpm --filter web e2e:server`); restart it after changing
  `convex/`. Sign-in codes are read from its `verification` table by
  `e2e/admin.ts`.
- `pnpm-workspace.yaml` overrides `rolldown` to 1.3.3 because 1.3.4 (needed
  by Vite, which Vitest uses) was published without its tarball. Drop the
  override once a later rolldown release installs.
- Only the Android app has a version number. The web app, backend and docs
  deploy from every push to `main`, so their version is the commit:
  `NEXT_PUBLIC_COMMIT_SHA` (set in `apps/web/next.config.ts` from
  `VERCEL_GIT_COMMIT_SHA` or git), returned by `/api/health` and shown at
  the bottom of Settings. Installed APKs keep calling the latest backend, so
  keep changes to public Convex functions backwards compatible (optional new
  args, new functions; remove old ones only once no release in use calls
  them).
- Add packages to the workspace that uses them (`pnpm --filter web add
  <pkg>`), not the root. After adding packages while `pnpm dev` is
  running, restart it.

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`packages/backend/convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

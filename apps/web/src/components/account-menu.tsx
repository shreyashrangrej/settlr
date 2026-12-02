'use client'

import { useState } from 'react'
import { ChevronsUpDown, LogOut, Moon, Settings, Sparkles, Sun } from 'lucide-react'
import { toast } from 'sonner'

import { APP_SECTIONS } from '#/components/app-nav'
import { PersonAvatar } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { useSession } from '#/components/providers'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { signOut } from '#/lib/auth-client'
import { applyTheme, originOf } from '#/lib/theme'

// The signed-in user's menu, with their details, shortcuts, the theme
// switch and sign-out. `row` is the sidebar's footer (avatar and name),
// `compact` the collapsed sidebar's (just the avatar); `avatar` is the round
// button in the top bar, whose menu also has the sections the mobile bar has
// no room for. Renders nothing when signed out.
// The user comes from the root layout, so the server and first client render
// agree.
export function AccountMenu({
  variant = 'avatar',
}: {
  variant?: 'avatar' | 'row' | 'compact'
}) {
  const { user } = useSession()
  const router = useAppRouter()
  const [pending, setPending] = useState(false)

  if (!user) return null
  const label = user.name || user.email

  async function onSignOut() {
    setPending(true)
    try {
      await signOut()
      // A full page load, so nothing of this account stays in memory.
      window.location.assign('/')
    } catch {
      toast.error('Couldn’t sign out. Try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <DropdownMenu>
      {variant === 'compact' ? (
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label="Account menu"
              title={label}
              className="flex h-9 w-full items-center rounded-lg pl-1.25 outline-none transition-colors duration-140 hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-foreground/6"
            />
          }
        >
          <PersonAvatar name={label} me className="size-6.5" />
        </DropdownMenuTrigger>
      ) : variant === 'row' ? (
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label="Account menu"
              className="flex h-9 min-w-0 flex-1 items-center gap-2.25 rounded-lg px-2 text-left outline-none transition-colors duration-140 hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-foreground/6"
            />
          }
        >
          <PersonAvatar name={label} me className="size-6.5" />
          {/* The email is in the menu; the row only has room for the name. */}
          <span className="min-w-0 flex-1 truncate text-sm font-medium" title={user.name || undefined}>
            {user.name || 'Your account'}
          </span>
          <ChevronsUpDown className="size-3.25 shrink-0 text-faint" />
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="w-auto px-0.5"
              aria-label="Account menu"
            />
          }
        >
          <PersonAvatar name={label} me className="size-6.5" />
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={variant === 'avatar' ? 'end' : 'start'} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 py-2 text-foreground">
            <PersonAvatar name={label} me />
            <span className="grid min-w-0">
              {user.name && (
                <span className="truncate text-sm font-medium">{user.name}</span>
              )}
              <span className="truncate text-xs font-normal text-muted-foreground">
                {user.email}
              </span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {variant === 'avatar' &&
            APP_SECTIONS.filter((section) => !section.mobile).map((section) => (
              <DropdownMenuItem key={section.to} onClick={() => router.push(section.to)}>
                <section.icon />
                {section.label}
              </DropdownMenuItem>
            ))}
          <DropdownMenuItem onClick={() => router.push('/pro')}>
            <Sparkles />
            Settlr Pro
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push('/settings')}>
            <Settings />
            Settings
          </DropdownMenuItem>
          {/* The theme switch lives here in both variants. Both labels
              render and the `dark:` variant picks one, so server and client
              agree. */}
          <DropdownMenuItem
            closeOnClick={false}
            onClick={(event) =>
              applyTheme(
                document.documentElement.classList.contains('dark') ? 'light' : 'dark',
                originOf(event.nativeEvent),
              )
            }
          >
            <Moon className="dark:hidden" />
            <Sun className="hidden dark:block" />
            <span className="dark:hidden">Dark mode</span>
            <span className="hidden dark:inline">Light mode</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={pending}
          onClick={onSignOut}
        >
          <LogOut />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

'use client'

import { useEffect, useRef, useState } from 'react'
import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { ArrowRight, Bell } from 'lucide-react'

import { GroupInviteRow, NotificationRow, RequestRow } from '#/components/notifications'
import { Button, buttonVariants } from '#/components/ui/button'
import { ItemGroup } from '#/components/ui/item'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '#/components/ui/popover'
import { Separator } from '#/components/ui/separator'
import { Spinner } from '#/components/ui/spinner'
import { cn } from '#/lib/utils'
import { api } from '@settlr/backend/convex/_generated/api'

// How many of each the dropdown shows; "More" opens the full page.
const PREVIEW = 5

/**
 * Header bell with the number of friend requests, group invites and unread
 * notifications.
 * It opens a dropdown with the latest ones; "More" goes to the full page.
 * The data loads in the browser (the server renders the bare bell) and then
 * updates live.
 */
export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const { data: count = 0 } = useQuery(convexQuery(api.notifications.unreadCount, {}))
  // Only subscribe to the notification feed while the dropdown is open; passing
  // `'skip'` tells `ConvexQueryClient` not to open a WebSocket subscription
  // until needed (TanStack's `enabled: false` still registers the Convex watch).
  const { data } = useQuery(
    convexQuery(api.notifications.list, open ? { limit: PREVIEW } : 'skip'),
  )
  const markAllRead = useConvexMutation(api.notifications.markAllRead)
  // What was unread when the dropdown opened stays highlighted while it's
  // open, even though opening it marks everything read.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  const markedThisOpenRef = useRef(false)
  const label = count > 0 ? `Notifications (${count > 99 ? '99+' : count} new)` : 'Notifications'
  const close = () => setOpen(false)

  useEffect(() => {
    if (!open) {
      markedThisOpenRef.current = false
      return
    }
    if (!data || markedThisOpenRef.current) return
    markedThisOpenRef.current = true
    const unread = data.items.filter((n) => !n.read)
    setFresh(new Set(unread.map((n) => n.id)))
    if (count > 0 || unread.length > 0) void markAllRead({})
  }, [open, data, count, markAllRead])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            title={label}
            className="relative data-popup-open:bg-raised data-popup-open:text-foreground"
          />
        }
      >
        <Bell className="size-4" />
        {count > 0 && (
          // The count is in the button's label; the dot just flags it.
          <span
            aria-hidden="true"
            className="absolute top-1.5 right-1.75 size-[7px] animate-pop rounded-full bg-primary ring-2 ring-background"
          />
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-1.5rem)] gap-0 p-0">
        <PopoverHeader className="px-4 pt-3 pb-2">
          <PopoverTitle className="text-base font-semibold">Notifications</PopoverTitle>
          <PopoverDescription className="text-xs">
            Friend requests, group invites, and expenses others shared with you.
          </PopoverDescription>
        </PopoverHeader>
        <Separator />
        <div className="max-h-[min(28rem,70vh)] overflow-y-auto p-1.5">
          {!data ? (
            <div className="grid place-items-center py-8">
              <Spinner />
            </div>
          ) : data.requests.length === 0 &&
            data.groupInvites.length === 0 &&
            data.items.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              You’re all caught up.
            </p>
          ) : (
            <ItemGroup className="gap-1">
              {data.requests.map((request) => (
                <RequestRow key={request.id} request={request} size="sm" onDone={close} />
              ))}
              {data.groupInvites.map((invite) => (
                <GroupInviteRow key={invite.id} invite={invite} size="sm" onDone={close} />
              ))}
              {data.items.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  isNew={fresh.has(item.id)}
                  size="sm"
                  onNavigate={close}
                />
              ))}
            </ItemGroup>
          )}
        </div>
        <Separator />
        <div className="p-1.5">
          <Link
            href="/notifications"
            onClick={close}
            className={cn(
              buttonVariants({ variant: 'ghost' }),
              'w-full justify-center no-underline',
            )}
          >
            More
            <ArrowRight />
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  )
}

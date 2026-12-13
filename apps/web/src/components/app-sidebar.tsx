"use client"

import { BrandMark } from "@alter-ego/ui/page/brand-mark"
import { Avatar, AvatarFallback, AvatarImage } from "@alter-ego/ui/ui/avatar"
import { Button } from "@alter-ego/ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@alter-ego/ui/ui/dropdown-menu"
import { Skeleton } from "@alter-ego/ui/ui/skeleton"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@alter-ego/ui/ui/tooltip"
import { cn } from "@alter-ego/ui/utils"
import {
  Settings,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  LogOut,
} from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useTranslations } from "next-intl"
import { forwardRef, useId, useState } from "react"

import { useAuth } from "@/hooks/use-auth"
import { visibleNavGroups, BOTTOM_ITEMS, areaOf, groupOf, isOnRoute, type NavGroup, type NavItem } from "@/lib/nav"

import type { catalogs } from "@/messages"
import type { ComponentPropsWithoutRef, ReactNode } from "react"

type NavItemSlug = keyof (typeof catalogs)["en"]["nav"]["item"]

export function useNavGroups(): NavGroup[] {
  return visibleNavGroups()
}

/** The words for the nav, in the app's language. `label` on the table stays English: it identifies a group or a page. */
export function useNavLabels() {
  const t = useTranslations()
  return {
    group: (group: NavGroup) => (group.module ? t(`nav.group.${group.module}`) : group.label),
    // The slug is the route; a test checks every nav href has its key, and every key a href.
    item: (item: NavItem) => t(`nav.item.${item.href.slice(1) as NavItemSlug}`),
  }
}

export function getInitials(name: string | null): string {
  if (!name) return "?"
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2)
}

// Shared with the phone's nav sheet. Group labels are 11px eyebrows, spaced rather than ruled off, in the
// group's area colour (the wrapper's data-area) with a dot.
export const NAV_GROUP_LABEL =
  "px-2 pt-2 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-area"

/**
 * Which group is open: the current page's, with one local pick that a navigation resets.
 * Settings is in no group, so it keeps the one you came from (the first on a fresh load).
 * Nothing is stored. `null` is a heading pressed shut.
 */
export function useOpenGroup(groups: NavGroup[]) {
  const pathname = usePathname()
  const here = groupOf(pathname)
  const [came, setCame] = useState<string | null>(null)
  if (here && here !== came) setCame(here)
  const [pick, setPick] = useState<{ path: string; label: string | null } | null>(null)
  if (pick && pick.path !== pathname) setPick(null)
  const base = here ?? came ?? groups[0]?.label ?? null
  const open = pick ? pick.label : base
  return { open, toggle: (label: string) => setPick({ path: pathname, label: open === label ? null : label }) }
}

/** A group's name with the dot of its area: the colour is never the only mark, the name is. */
function AreaLabel({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-area" />
      {children}
    </span>
  )
}

interface NavGroupSectionProps {
  group: NavGroup
  /** More than one group: the label is a heading button; alone, it is the plain eyebrow. */
  disclosure: boolean
  open: boolean
  onToggle: () => void
  children: ReactNode
}

/** A group: its label (a button when there are several groups) and, while open, its links. */
export function NavGroupSection({ group, disclosure, open, onToggle, children }: NavGroupSectionProps) {
  const id = useId()
  const label = useNavLabels().group(group)
  return (
    <div data-area={group.module} className="flex flex-col gap-1">
      {disclosure ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
          className={cn(
            NAV_GROUP_LABEL,
            "flex w-full items-center justify-between rounded-lg text-left transition-colors pointer-coarse:min-h-11",
            "hover:text-area-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
          )}
        >
          <AreaLabel>{label}</AreaLabel>
          <ChevronDown aria-hidden className={cn("size-3.5 transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />
        </button>
      ) : (
        <p className={NAV_GROUP_LABEL}>
          <AreaLabel>{label}</AreaLabel>
        </p>
      )}
      {open && (
        <div id={id} className="flex flex-col gap-1">
          {children}
        </div>
      )}
    </div>
  )
}

interface NavLinkProps extends Omit<ComponentPropsWithoutRef<typeof Link>, "href"> {
  item: NavItem
  active: boolean
  collapsed?: boolean
  /** A one-page area standing as the area's control: its icon wears the area's colour. */
  areaControl?: boolean
}

/** A nav link: 36px (44 on touch), the current page in medium weight on the accent. */
export const NavLink = forwardRef<HTMLAnchorElement, NavLinkProps>(
  ({ item, active, collapsed = false, areaControl = false, className, ...props }, ref) => {
    const Icon = item.icon
    const label = useNavLabels().item(item)
    return (
      <Link
        ref={ref}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-9 items-center gap-3 rounded-lg px-2 text-sm text-subtle-foreground transition-colors motion-reduce:transition-none pointer-coarse:min-h-11",
          "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active && "bg-area-soft font-medium text-area-ink hover:bg-area-soft hover:text-area-ink",
          collapsed && "justify-center px-0",
          areaControl && !active && "text-area",
          className,
        )}
        {...props}
      >
        <Icon aria-hidden className="size-4 shrink-0" />
        {/* Collapsed, the name moves to a tooltip on screen and stays the link's name. */}
        <span className={cn(collapsed && "sr-only")}>{label}</span>
      </Link>
    )
  },
)
NavLink.displayName = "NavLink"

/** A collapsed area: one icon in its colour that opens, on a click, a menu of its pages. */
function AreaMenu({ group, current, pathname }: { group: NavGroup; current: boolean; pathname: string }) {
  const labels = useNavLabels()
  const name = labels.group(group)
  const Icon = group.icon
  return (
    <DropdownMenu>
      {/* No tooltip: the menu's eyebrow names the area, and a tooltip opened when the menu
          handed focus back to the button, over the page. */}
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={name}
          className={cn(
            "flex h-9 items-center justify-center rounded-lg text-area transition-colors motion-reduce:transition-none pointer-coarse:min-h-11",
            "hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-accent",
            current && "bg-area-soft text-area-ink hover:bg-area-soft",
          )}
        >
          <Icon aria-hidden className="size-4 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      {/* Portalled out of the rail, so the area is set again for the colours. */}
      <DropdownMenuContent side="right" align="start" data-area={group.module} className="w-52">
        <DropdownMenuLabel className={cn(NAV_GROUP_LABEL, "font-semibold")}>
          <AreaLabel>{name}</AreaLabel>
        </DropdownMenuLabel>
        {group.items.map((item) => (
          <DropdownMenuItem key={item.href} asChild className="cursor-pointer [&>svg]:text-current">
            <NavLink item={item} active={isOnRoute(pathname, item.href)} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AppSidebar() {
  const [collapsed, setCollapsed] = useState(false)
  const pathname = usePathname()
  const { user, loading, signOut } = useAuth()
  const navGroups = useNavGroups()
  const { open, toggle } = useOpenGroup(navGroups)
  const t = useTranslations()
  const labels = useNavLabels()

  const link = (item: NavItem, active: boolean, areaControl = false) =>
    collapsed ? (
      <Tooltip key={item.href}>
        <TooltipTrigger asChild>
          <NavLink item={item} active={active} collapsed areaControl={areaControl} />
        </TooltipTrigger>
        <TooltipContent side="right">{labels.item(item)}</TooltipContent>
      </Tooltip>
    ) : (
      <NavLink key={item.href} item={item} active={active} />
    )

  return (
    <TooltipProvider delayDuration={0}>
      <aside
        className={cn(
          "sticky top-0 hidden h-screen flex-col border-r border-sidebar-border bg-sidebar md:flex",
          "transition-[width] duration-300 motion-reduce:transition-none",
          collapsed ? "w-[60px]" : "w-[240px]"
        )}
      >
        <div className={cn("flex shrink-0 items-center pt-6 pb-6", collapsed ? "justify-center" : "px-5")}>
          <BrandMark withName={!collapsed} />
        </div>

        {/* The links scroll; Settings and the user stay pinned below them, so a short
            screen never pushes them out of sight. */}
        <nav aria-label={t("nav.main")} className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-y-none px-3 pt-0.5 pb-3">
            {navGroups.map((group) =>
              collapsed ? (
                // The icon rail: one control per area, or the page icons when there is no area to choose between.
                <div key={group.label} data-area={group.module} className="flex flex-col gap-1">
                  {navGroups.length === 1 || group.items.length === 1 ? (
                    group.items.map((item) => link(item, isOnRoute(pathname, item.href), navGroups.length > 1))
                  ) : (
                    <AreaMenu group={group} current={areaOf(pathname) === group.module} pathname={pathname} />
                  )}
                </div>
              ) : (
                <NavGroupSection
                  key={group.label}
                  group={group}
                  disclosure={navGroups.length > 1}
                  open={navGroups.length === 1 || open === group.label}
                  onToggle={() => toggle(group.label)}
                >
                  {group.items.map((item) => link(item, isOnRoute(pathname, item.href)))}
                </NavGroupSection>
              ),
            )}
          </div>
          <div className="flex shrink-0 flex-col gap-1 border-t border-sidebar-border px-3 pt-3">
            {BOTTOM_ITEMS.map((item) => link(item, pathname === item.href))}
          </div>
        </nav>

        <div className="flex shrink-0 flex-col gap-1 px-3 pt-1 pb-3">
          {/* The user menu, with the collapse toggle beside it (under it when collapsed). */}
          <div className={cn("flex items-center gap-1", collapsed && "flex-col")}>
            {loading ? (
              <div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5">
                <Skeleton className="h-8 w-8 rounded-full" />
                {!collapsed && <Skeleton className="h-4 w-24" />}
              </div>
            ) : user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm text-sidebar-foreground transition-colors motion-reduce:transition-none",
                      "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      collapsed && "w-9 flex-none justify-center px-0"
                    )}
                  >
                    <Avatar className="h-8 w-8">
                      <AvatarImage
                        src={user.photoURL ?? undefined}
                        alt={user.displayName ?? t("nav.user")}
                      />
                      <AvatarFallback className="text-xs font-semibold text-subtle-foreground">
                        {getInitials(user.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    {/* Collapsed, the name stays the button's name for a screen reader, as on NavLink. */}
                    <span className={cn("flex min-w-0 flex-col", collapsed && "sr-only")}>
                      <span className="truncate font-medium">
                        {user.displayName ?? user.email}
                      </span>
                      {user.displayName && (
                        <span className="truncate text-xs text-muted-foreground">{user.email}</span>
                      )}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start" className="w-56">
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col space-y-1">
                      <p className="text-sm font-medium">
                        {user.displayName ?? t("nav.user")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {user.email}
                      </p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/settings">
                      <Settings className="h-4 w-4" />
                      {t("nav.item.settings")}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => signOut()}>
                    <LogOut className="h-4 w-4" />
                    {t("nav.signOut")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-subtle-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  onClick={() => setCollapsed((prev) => !prev)}
                >
                  {collapsed ? (
                    <ChevronsRight className="h-4 w-4" />
                  ) : (
                    <ChevronsLeft className="h-4 w-4" />
                  )}
                  <span className="sr-only">
                    {collapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar")}
                  </span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {collapsed ? t("nav.expand") : t("nav.collapse")}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
      </aside>

    </TooltipProvider>
  )
}

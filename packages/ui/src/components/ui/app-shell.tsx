import {
  ChevronLeft,
  ChevronRight,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  X,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { cn } from "../../lib/utils"

export interface AppShellNavItem {
  id: string
  label: string
  icon: ReactNode
  badge?: number
  active: boolean
  onSelect?: () => void
  renderLink?: (props: {
    className: string
    children: ReactNode
    title?: string
    "aria-label"?: string
    "aria-current"?: "page"
  }) => ReactNode
}

export interface AppShellNavSection {
  title?: string
  items: AppShellNavItem[]
}

export interface AppShellProps {
  brandName?: string
  brandIcon?: ReactNode
  onBrandClick?: () => void
  sections: AppShellNavSection[]
  cta?: ReactNode | ((collapsed: boolean) => ReactNode)
  accountSection?: ReactNode | ((collapsed: boolean) => ReactNode)
  /** Render the borderless macOS/desktop top drag bar with `< >` chevrons */
  desktopTitlebar?: boolean
  canGoBack?: boolean
  canGoForward?: boolean
  onGoBack?: () => void
  onGoForward?: () => void
  titlebarEnd?: ReactNode
  /** Light/dark mode toggle state & handler (shown cleanly in sidebar header) */
  isDark?: boolean
  onToggleTheme?: () => void
  topBanner?: ReactNode
  children: ReactNode
  contentClassName?: string
}

export function TelporaMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 12 64 36"
      className={cn("inline-block h-6 w-11 shrink-0", className)}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M15 36 A17 17 0 0 1 49 36 Z M27.8 27.5 a4.2 4.2 0 1 0 8.4 0 a4.2 4.2 0 1 0 -8.4 0"
        fill="var(--brand-lime, #c4e58a)"
        fillRule="evenodd"
      />
      <rect x="8" y="33.4" width="48" height="7.6" rx="3.8" fill="currentColor" />
    </svg>
  )
}

export function AppShell({
  brandName = "Telpora",
  brandIcon,
  onBrandClick,
  sections,
  cta,
  accountSection,
  desktopTitlebar = false,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  titlebarEnd,
  isDark,
  onToggleTheme,
  topBanner,
  children,
  contentClassName,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  const sidebarNode = (isMobileDrawer: boolean) => {
    const isCompact = !isMobileDrawer && collapsed
    return (
      <aside
        data-slot="app-sidebar"
        className={cn(
          "flex shrink-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-card transition-[width] duration-200",
          isMobileDrawer
            ? "my-3 ms-3 w-[252px]"
            : cn(
                "ms-3 mb-3",
                desktopTitlebar ? "mt-0" : "mt-3",
                isCompact ? "w-[72px]" : "w-[248px]"
              )
        )}
      >
        {/* Sidebar Header — Openship style */}
        <div
          className={cn(
            "flex items-center px-4 py-5",
            isCompact ? "flex-col gap-2.5 pb-3" : "justify-between"
          )}
        >
          <button
            type="button"
            onClick={onBrandClick}
            className="flex min-w-0 items-center gap-2.5 text-left outline-none"
          >
            {brandIcon ?? <TelporaMark />}
            {!isCompact && (
              <span className="truncate text-[15px] font-semibold tracking-tight text-foreground">
                {brandName}
              </span>
            )}
          </button>

          <div className={cn("flex items-center", isCompact ? "flex-col gap-1" : "gap-0.5")}>
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
                title={isDark ? "Switch to light theme" : "Switch to dark theme"}
                className="flex size-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
              >
                {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => (isMobileDrawer ? setMobileOpen(false) : setCollapsed((v) => !v))}
              aria-label={
                isMobileDrawer
                  ? "Close navigation"
                  : isCompact
                    ? "Expand sidebar"
                    : "Collapse sidebar"
              }
              title={
                isMobileDrawer
                  ? "Close navigation"
                  : isCompact
                    ? "Expand sidebar"
                    : "Collapse sidebar"
              }
              className="flex size-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
            >
              {isMobileDrawer ? (
                <X className="size-4" />
              ) : isCompact ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </button>
          </div>
        </div>

        <div className="mx-3 h-px bg-border/60" />

        {/* Scrollable Navigation Sections with soft bottom fade */}
        <div className="relative min-h-0 flex-1">
          <nav className="h-full overflow-y-auto px-3 pt-3 pb-10">
            {sections.map((section, idx) => (
              <div key={section.title ?? idx} className={idx > 0 ? "mt-5" : undefined}>
                {!isCompact && section.title && (
                  <p className="mb-1.5 px-2.5 text-[10.5px] font-semibold tracking-widest text-muted-foreground/60 uppercase">
                    {section.title}
                  </p>
                )}
                {isCompact && idx > 0 && <div className="mx-2 my-3 h-px bg-border/60" />}
                <div className="space-y-0.5">
                  {section.items.map((item) => {
                    const cls = cn(
                      "relative flex w-full items-center rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors",
                      isCompact ? "justify-center" : "gap-3",
                      item.active
                        ? "bg-foreground/[0.075] text-foreground"
                        : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
                    )
                    const content = (
                      <>
                        <span className="flex shrink-0 items-center justify-center [&_svg]:size-[17px]">
                          {item.icon}
                        </span>
                        {!isCompact && (
                          <span className="flex-1 truncate text-left">{item.label}</span>
                        )}
                        {!isCompact && item.badge !== undefined && item.badge > 0 && (
                          <span className="shrink-0 text-xs text-muted-foreground/60 tabular-nums">
                            {item.badge}
                          </span>
                        )}
                      </>
                    )

                    if (item.renderLink) {
                      return (
                        <div key={item.id} onClick={() => isMobileDrawer && setMobileOpen(false)}>
                          {item.renderLink({
                            className: cls,
                            children: content,
                            title: isCompact ? item.label : undefined,
                            "aria-label": item.label,
                            "aria-current": item.active ? "page" : undefined,
                          })}
                        </div>
                      )
                    }

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          item.onSelect?.()
                          if (isMobileDrawer) setMobileOpen(false)
                        }}
                        title={isCompact ? item.label : undefined}
                        aria-label={item.label}
                        aria-current={item.active ? "page" : undefined}
                        className={cls}
                      >
                        {content}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </nav>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-card to-transparent" />
        </div>

        {/* Bottom Primary CTA (Openship signature position) */}
        {cta && (
          <div className="px-3 pb-2">
            {typeof cta === "function" ? cta(isCompact) : cta}
          </div>
        )}

        {/* Account Section */}
        {accountSection && (
          <div className="px-3 pt-1 pb-3.5">
            <div className="mx-2 mb-2.5 h-px bg-border/60" />
            {!isCompact && (
              <p className="mb-1.5 px-2 text-[10.5px] font-semibold tracking-widest text-muted-foreground/60 uppercase">
                Account
              </p>
            )}
            <div className={isCompact ? "flex justify-center" : undefined}>
              {typeof accountSection === "function" ? accountSection(isCompact) : accountSection}
            </div>
          </div>
        )}
      </aside>
    )
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      {/* Seamless Borderless Desktop Titlebar (matching Openship's 44px drag strip) */}
      {desktopTitlebar && (
        <div
          data-tauri-drag-region
          className="flex h-11 shrink-0 items-center bg-background pr-3 pl-[84px] select-none"
        >
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={!canGoBack}
              onClick={onGoBack}
              aria-label="Back"
              className="flex size-7 items-center justify-center rounded-full text-foreground/60 transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:pointer-events-none disabled:opacity-20"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={onGoForward}
              aria-label="Forward"
              className="flex size-7 items-center justify-center rounded-full text-foreground/60 transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:pointer-events-none disabled:opacity-20"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          <div data-tauri-drag-region className="h-full flex-1" />
          {titlebarEnd && <div className="flex items-center gap-1">{titlebarEnd}</div>}
        </div>
      )}

      {topBanner}

      {/* Mobile Header (web only) */}
      {!desktopTitlebar && (
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border/50 px-4 md:hidden">
          <span className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
            {brandIcon ?? <TelporaMark className="h-5 w-9" />}
            {brandName}
          </span>
          <div className="flex items-center gap-1">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Toggle theme"
                className="flex size-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="flex size-9 items-center justify-center rounded-xl text-foreground hover:bg-muted"
            >
              <Menu className="size-5" />
            </button>
          </div>
        </header>
      )}

      {/* Main Flex Row: Floating Rounded Sidebar + Seamless Content Canvas */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Mobile Drawer */}
        {mobileOpen && (
          <>
            <div
              aria-hidden="true"
              className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] md:hidden"
              onClick={() => setMobileOpen(false)}
            />
            <div className="fixed inset-y-0 start-0 z-50 flex md:hidden">
              {sidebarNode(true)}
            </div>
          </>
        )}

        {/* Desktop Floating Sidebar */}
        <div className={cn("hidden md:flex", desktopTitlebar && "flex!")}>
          {sidebarNode(false)}
        </div>

        {/* Content Scroll Area */}
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain">
          <div
            className={cn(
              "mx-auto w-full max-w-[1440px] px-6 py-6 lg:px-8",
              contentClassName
            )}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}

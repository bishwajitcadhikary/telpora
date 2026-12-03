import { cn } from "../../lib/utils"
import type { ReactNode } from "react"

export interface UnderlineTabItem<K extends string = string> {
  key: K
  label: string
  icon?: ReactNode
  count?: number
  hidden?: boolean
}

export interface UnderlineTabsProps<K extends string = string> {
  tabs: UnderlineTabItem<K>[]
  value: K
  onChange: (key: K) => void
  className?: string
}

export function UnderlineTabs<K extends string = string>({
  tabs,
  value,
  onChange,
  className,
}: UnderlineTabsProps<K>) {
  const visible = tabs.filter((t) => !t.hidden)

  return (
    <div
      role="tablist"
      data-slot="underline-tabs"
      className={cn(
        "flex items-center gap-1 overflow-x-auto border-b border-border/60",
        className
      )}
    >
      {visible.map((tab) => {
        const active = tab.key === value
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={cn(
              "relative inline-flex shrink-0 items-center gap-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors outline-none",
              active
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground/80"
            )}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.count !== undefined && tab.count > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                  active
                    ? "bg-muted text-foreground"
                    : "bg-muted/60 text-muted-foreground"
                )}
              >
                {tab.count}
              </span>
            )}
            {active && (
              <span className="absolute inset-x-3.5 bottom-0 h-0.5 rounded-full bg-primary" />
            )}
          </button>
        )
      })}
    </div>
  )
}

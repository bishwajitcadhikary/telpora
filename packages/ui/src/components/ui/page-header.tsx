import { cn } from "../../lib/utils"
import type { ReactNode } from "react"

export interface PageHeaderProps {
  title: string
  description?: ReactNode
  actions?: ReactNode
  className?: string
}

export function PageHeader({
  title,
  description,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      data-slot="page-header"
      className={cn("mb-6 flex flex-wrap items-center justify-between gap-4", className)}
    >
      <div className="min-w-0 flex-1">
        <h1
          className="text-2xl font-medium text-foreground/95"
          style={{ letterSpacing: "-0.3px" }}
        >
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground/80">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

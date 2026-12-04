export function CloudMeshEmblem({ className = '' }: { className?: string }) {
    return (
        <div
            aria-hidden="true"
            className={`inline-flex size-12 items-center justify-center rounded-2xl border border-border/80 bg-background/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-transform duration-300 group-hover:-translate-y-0.5 ${className}`}
        >
            <svg viewBox="0 0 36 36" fill="none" className="size-7">
                {/* Outer architectural orbital ring */}
                <circle
                    cx="18"
                    cy="18"
                    r="12.5"
                    stroke="currentColor"
                    strokeOpacity="0.22"
                    strokeWidth="1.2"
                    strokeDasharray="2.5 2.5"
                />
                {/* Meridian arcs */}
                <ellipse
                    cx="18"
                    cy="18"
                    rx="12.5"
                    ry="5.5"
                    stroke="currentColor"
                    strokeOpacity="0.4"
                    strokeWidth="1.2"
                />
                <ellipse
                    cx="18"
                    cy="18"
                    rx="5.5"
                    ry="12.5"
                    stroke="currentColor"
                    strokeOpacity="0.4"
                    strokeWidth="1.2"
                />
                {/* Signal arcs & nodes */}
                <circle cx="9.5" cy="14" r="2" fill="currentColor" fillOpacity="0.85" />
                <circle cx="26.5" cy="22" r="2" fill="currentColor" fillOpacity="0.85" />
                {/* Active brand-lime edge vertex */}
                <circle cx="18" cy="18" r="5" fill="#c4e58a" fillOpacity="0.22" />
                <circle
                    cx="18"
                    cy="18"
                    r="2.6"
                    fill="#c4e58a"
                    stroke="currentColor"
                    strokeOpacity="0.35"
                    strokeWidth="0.75"
                />
            </svg>
        </div>
    );
}

export function SelfHostedEdgeEmblem({ className = '' }: { className?: string }) {
    return (
        <div
            aria-hidden="true"
            className={`inline-flex size-12 items-center justify-center rounded-2xl border border-white/14 bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] transition-transform duration-300 group-hover:-translate-y-0.5 dark:border-border/80 dark:bg-background/80 ${className}`}
        >
            <svg viewBox="0 0 36 36" fill="none" className="size-7">
                {/* Upper edge blade */}
                <rect
                    x="6"
                    y="7.5"
                    width="24"
                    height="8.5"
                    rx="2.5"
                    stroke="currentColor"
                    strokeOpacity="0.8"
                    strokeWidth="1.25"
                />
                <circle cx="10.5" cy="11.75" r="1.4" fill="#c4e58a" />
                <path
                    d="M15 11.75H26"
                    stroke="currentColor"
                    strokeOpacity="0.35"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                />

                {/* Lower edge blade */}
                <rect
                    x="6"
                    y="20"
                    width="24"
                    height="8.5"
                    rx="2.5"
                    stroke="currentColor"
                    strokeOpacity="0.45"
                    strokeWidth="1.25"
                />
                <circle cx="10.5" cy="24.25" r="1.4" fill="currentColor" fillOpacity="0.65" />
                <path
                    d="M15 24.25H26"
                    stroke="currentColor"
                    strokeOpacity="0.28"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                />

                {/* Multiplexer bridge connector */}
                <path d="M18 16V20" stroke="#c4e58a" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
        </div>
    );
}

export function LocalDaemonMcpEmblem({ className = '' }: { className?: string }) {
    return (
        <div
            aria-hidden="true"
            className={`inline-flex size-12 items-center justify-center rounded-2xl border border-border/80 bg-background/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-transform duration-300 group-hover:-translate-y-0.5 ${className}`}
        >
            <svg viewBox="0 0 36 36" fill="none" className="size-7">
                {/* Bus lines from central daemon hub to CLI, Desktop, AI/MCP */}
                <path
                    d="M18 13V7.5"
                    stroke="currentColor"
                    strokeOpacity="0.45"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                />
                <path
                    d="M13.5 21L8.5 25.5"
                    stroke="currentColor"
                    strokeOpacity="0.45"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                />
                <path
                    d="M22.5 21L27.5 25.5"
                    stroke="currentColor"
                    strokeOpacity="0.45"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                />

                {/* Satellite terminals */}
                <rect
                    x="15"
                    y="4.5"
                    width="6"
                    height="4"
                    rx="1.25"
                    stroke="currentColor"
                    strokeOpacity="0.7"
                    strokeWidth="1.2"
                />
                <rect
                    x="4.5"
                    y="24.5"
                    width="6"
                    height="6"
                    rx="1.5"
                    stroke="currentColor"
                    strokeOpacity="0.7"
                    strokeWidth="1.2"
                />
                <rect
                    x="25.5"
                    y="24.5"
                    width="6"
                    height="6"
                    rx="1.5"
                    stroke="currentColor"
                    strokeOpacity="0.7"
                    strokeWidth="1.2"
                />

                {/* Central unified telporad hub */}
                <rect
                    x="13"
                    y="13"
                    width="10"
                    height="10"
                    rx="2.75"
                    fill="#c4e58a"
                    fillOpacity="0.16"
                    stroke="currentColor"
                    strokeOpacity="0.85"
                    strokeWidth="1.25"
                />
                <circle cx="18" cy="18" r="2.1" fill="#c4e58a" />
            </svg>
        </div>
    );
}

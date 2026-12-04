import { Link } from '@inertiajs/react';
import { Button } from '@telpora/ui/button';
import { ArrowRight, ShieldCheck } from 'lucide-react';

import { DownloadSection } from '@/components/download-section';
import { TrayReplica } from '@/components/marketing/app-replicas/tray-replica';
import { WorkbenchReplica } from '@/components/marketing/app-replicas/workbench-replica';
import { BrandIcon } from '@/components/marketing/brand-icon';
import { HeroSignalCanvas } from '@/components/marketing/hero-signal-canvas';
import { HeroMaskLine, HeroSettle } from '@/components/marketing/motion-primitives';
import { SeoHead } from '@/components/marketing/seo-head';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface DownloadPageProps {
    appHost: string;
    tunnelDomain: string;
    appVersion: string;
}

export default function DownloadPage({ appHost, tunnelDomain, appVersion }: DownloadPageProps) {
    const version = appVersion || '0.1.0-alpha.2';

    return (
        <MarketingLayout appVersion={version}>
            <SeoHead
                title="Download Telpora"
                description="Download Telpora Desktop Workbench and CLI for macOS (Apple Silicon & Intel), Windows, and Linux via Homebrew, shell installer, or verified release archives."
                path="/download"
                appHost={appHost}
            />

            {/* Openship-inspired Download Hero */}
            <section className="telpora-hero-ambient relative overflow-x-clip pt-14 pb-16 sm:pt-22 sm:pb-20">
                <HeroSignalCanvas />
                <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="mx-auto max-w-2xl text-center">
                        <h1 className="text-5xl font-semibold tracking-[-0.04em] text-foreground sm:text-6xl sm:leading-[1.04]">
                            <HeroMaskLine delay={0}>Install Telpora.</HeroMaskLine>
                            <HeroMaskLine delay={0.09} className="font-light text-muted-foreground">
                                Tunnel in seconds.
                            </HeroMaskLine>
                        </h1>
                        <HeroSettle delay={0.22}>
                            <p className="mt-5 text-base leading-relaxed text-muted-foreground">
                                Your machine, your local ports, your edge. Native Desktop Workbench, menu bar tray, and
                                single-binary Rust CLI — pre-selected for your device below.
                            </p>
                            <div className="mt-4 flex flex-wrap items-center justify-center gap-4 font-mono text-xs text-muted-foreground">
                                <span className="inline-flex items-center gap-1.5">
                                    <BrandIcon name="homebrew" alt="Homebrew" className="size-3.5" />
                                    Homebrew Tap
                                </span>
                                <span>·</span>
                                <span>FSL-1.1-Apache-2.0</span>
                                <span>·</span>
                                <span>v{version}</span>
                            </div>
                        </HeroSettle>
                    </div>

                    <div className="mt-12">
                        <DownloadSection appVersion={version} compactHeader />
                    </div>
                </div>
            </section>

            {/* Full Native Window + Tray Showcase */}
            <section className="border-t border-border py-20 sm:py-24">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="mb-10 max-w-2xl">
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                            What is inside the installer
                        </p>
                        <h2 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
                            Full Workbench and menu bar tray.
                            <span className="block font-light text-muted-foreground">
                                Powered by one shared local daemon.
                            </span>
                        </h2>
                    </div>

                    <div className="grid items-start gap-8 lg:grid-cols-12">
                        <div className="lg:col-span-8">
                            <WorkbenchReplica tunnelDomain={tunnelDomain} initialTab="inspector" />
                        </div>
                        <div className="space-y-4 lg:col-span-4">
                            <TrayReplica tunnelDomain={tunnelDomain} />
                            <p className="text-center text-xs text-muted-foreground">
                                Tunnels started from CLI or Tray share the exact same{' '}
                                <code className="font-mono">telporad</code> process and traffic inspector.
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* SHA256 Checksum & First Run Verification */}
            <section className="border-t border-border py-20 sm:py-24">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid gap-10 lg:grid-cols-12">
                        <div className="space-y-4 lg:col-span-5">
                            <div className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                                <ShieldCheck className="size-4 text-success" />
                                Release Integrity
                            </div>
                            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                Verify every binary with SHA-256.
                            </h2>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                Every GitHub Release publishes a deterministic{' '}
                                <code className="font-mono text-xs text-foreground">SHA256SUMS.txt</code> manifest
                                generated directly inside our CI workflow.
                            </p>
                            <div className="flex flex-wrap gap-3 pt-2">
                                <Button
                                    variant="outline"
                                    nativeButton={false}
                                    render={<Link href="/docs/getting-started/installation" />}
                                >
                                    Full installation guide
                                    <ArrowRight className="size-4" />
                                </Button>
                                <Link
                                    href="/changelog"
                                    className="inline-flex items-center gap-1 px-2 py-2 text-sm text-muted-foreground hover:text-foreground"
                                >
                                    View changelog
                                </Link>
                            </div>
                        </div>

                        <div className="space-y-4 lg:col-span-7">
                            <SiteCodeBlock
                                title="Verify downloaded checksum (macOS / Linux)"
                                language="bash"
                                code={`# Download manifest and verify archive integrity
curl -fsSLO https://github.com/bishwajitcadhikary/telpora/releases/download/v${version}/SHA256SUMS.txt
shasum -a 256 -c SHA256SUMS.txt --ignore-missing`}
                            />
                            <SiteCodeBlock
                                title="First run after install"
                                language="bash"
                                code={`telpora login
telpora share 3000 --subdomain my-app`}
                            />
                        </div>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}

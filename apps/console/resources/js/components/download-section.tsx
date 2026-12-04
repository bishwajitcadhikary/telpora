import { appConfig } from '@telpora/shared/config';
import { Button } from '@telpora/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import { ArrowUpRight, Check, Copy, Download, FileArchive } from 'lucide-react';
import { useEffect, useState } from 'react';

import { BrandIcon } from '@/components/marketing/brand-icon';

type PlatformOs = 'macos' | 'windows' | 'linux';
type CpuArch = 'arm64' | 'x64';

interface DetectedDevice {
    os: PlatformOs;
    arch: CpuArch;
    detected: boolean;
    uncertainMacArch: boolean;
}

interface NavigatorUAData {
    platform?: string;
    getHighEntropyValues?: (hints: string[]) => Promise<{
        architecture?: string;
        platform?: string;
    }>;
}

interface NavigatorWithUAData extends Navigator {
    userAgentData?: NavigatorUAData;
}

interface DownloadSectionProps {
    appVersion?: string;
    compactHeader?: boolean;
}

const DEFAULT_VERSION = '0.1.0-alpha.2';
const HOMEBREW_TAP = 'bishwajitcadhikary/telpora';
const BREW_CLI_CMD = `brew install ${HOMEBREW_TAP}/telpora`;
const BREW_CASK_CMD = `brew install --cask ${HOMEBREW_TAP}/telpora-desktop`;
const CURL_INSTALL_CMD = `curl -fsSL https://raw.githubusercontent.com/${HOMEBREW_TAP}/main/infra/distribution/install.sh | sh`;
const XATTR_FIX_CMD = 'xattr -cr /Applications/Telpora.app';

function normalizeVersion(raw?: string): string {
    const cleaned = (raw ?? '').trim().replace(/^v/, '');
    return cleaned || DEFAULT_VERSION;
}

async function detectDevice(): Promise<DetectedDevice> {
    const nav = navigator as NavigatorWithUAData;
    const ua = navigator.userAgent || '';
    const platform = nav.userAgentData?.platform || navigator.platform || '';
    const combined = `${platform} ${ua}`;

    let os: PlatformOs = 'macos';
    let detected = true;

    if (/win/i.test(platform) || /windows/i.test(ua)) {
        os = 'windows';
    } else if (/iphone|ipad|ipod|android/i.test(ua)) {
        os = 'macos';
        detected = false;
    } else if (/mac|darwin/i.test(combined)) {
        os = 'macos';
    } else if (/linux|x11|cros/i.test(combined)) {
        os = 'linux';
    } else {
        os = 'macos';
        detected = false;
    }

    let arch: CpuArch = os === 'macos' ? 'arm64' : 'x64';
    let uncertainMacArch = os === 'macos';

    try {
        const hints = await nav.userAgentData?.getHighEntropyValues?.(['architecture']);
        const hintArch = hints?.architecture?.toLowerCase();
        if (hintArch === 'arm') {
            arch = 'arm64';
            uncertainMacArch = false;
        } else if (hintArch === 'x86') {
            arch = 'x64';
            uncertainMacArch = false;
        }
    } catch {
        // Fall back to user-agent signals
    }

    if (uncertainMacArch && /arm64|aarch64|apple/i.test(combined) && !/intel/i.test(ua)) {
        arch = 'arm64';
        uncertainMacArch = false;
    } else if (os === 'linux' && /aarch64|arm64/i.test(combined)) {
        arch = 'arm64';
    }

    return { os, arch, detected, uncertainMacArch };
}

function CopyCommandBox({ label, command, note }: { label: string; command: string; note?: string }) {
    const [copied, setCopied] = useState(false);

    const handleCopy = () => {
        void navigator.clipboard?.writeText(command);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
    };

    return (
        <div className="rounded-xl border border-border bg-muted/40 p-3.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
                <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                >
                    {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                    {copied ? 'Copied' : 'Copy'}
                </button>
            </div>
            <pre className="overflow-x-auto font-mono text-xs text-foreground">{command}</pre>
            {note ? <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{note}</p> : null}
        </div>
    );
}

export function DownloadSection({ appVersion, compactHeader = false }: DownloadSectionProps) {
    const version = normalizeVersion(appVersion);
    const releaseTag = `v${version}`;
    const downloadBase = `${appConfig.releasesUrl}/download/${releaseTag}`;
    const tagPageUrl = `${appConfig.releasesUrl}/tag/${releaseTag}`;

    const [selectedOs, setSelectedOs] = useState<PlatformOs>('macos');
    const [macArch, setMacArch] = useState<CpuArch>('arm64');
    const [linuxArch, setLinuxArch] = useState<CpuArch>('x64');
    const [device, setDevice] = useState<DetectedDevice>({
        os: 'macos',
        arch: 'arm64',
        detected: false,
        uncertainMacArch: true,
    });

    useEffect(() => {
        let active = true;
        void detectDevice().then((result) => {
            if (!active) return;
            setDevice(result);
            setSelectedOs(result.os);
            if (result.os === 'macos') {
                setMacArch(result.arch);
            } else if (result.os === 'linux') {
                setLinuxArch(result.arch);
            }
        });
        return () => {
            active = false;
        };
    }, []);

    const assets = {
        macArmDmg: {
            filename: `Telpora_${version}_aarch64.dmg`,
            href: `${downloadBase}/Telpora_${version}_aarch64.dmg`,
            shortLabel: 'Apple Silicon',
        },
        macIntelDmg: {
            filename: `Telpora_${version}_x64.dmg`,
            href: `${downloadBase}/Telpora_${version}_x64.dmg`,
            shortLabel: 'Intel x64',
        },
        winSetup: {
            filename: `Telpora_${version}_x64-setup.exe`,
            href: `${downloadBase}/Telpora_${version}_x64-setup.exe`,
        },
        linuxAppImage: {
            filename: `Telpora_${version}_amd64.AppImage`,
            href: `${downloadBase}/Telpora_${version}_amd64.AppImage`,
        },
        linuxDeb: {
            filename: `Telpora_${version}_amd64.deb`,
            href: `${downloadBase}/Telpora_${version}_amd64.deb`,
        },
        linuxRpm: {
            filename: `Telpora-${version}-1.x86_64.rpm`,
            href: `${downloadBase}/Telpora-${version}-1.x86_64.rpm`,
        },
        cliMacArm: {
            filename: 'telpora-aarch64-apple-darwin.tar.gz',
            href: `${downloadBase}/telpora-aarch64-apple-darwin.tar.gz`,
            label: 'Apple Silicon CLI (.tar.gz)',
        },
        cliMacIntel: {
            filename: 'telpora-x86_64-apple-darwin.tar.gz',
            href: `${downloadBase}/telpora-x86_64-apple-darwin.tar.gz`,
            label: 'Intel x64 CLI (.tar.gz)',
        },
        cliLinuxX64: {
            filename: 'telpora-x86_64-unknown-linux-musl.tar.gz',
            href: `${downloadBase}/telpora-x86_64-unknown-linux-musl.tar.gz`,
            label: 'Linux x86_64 static (.tar.gz)',
        },
        cliLinuxArm64: {
            filename: 'telpora-aarch64-unknown-linux-musl.tar.gz',
            href: `${downloadBase}/telpora-aarch64-unknown-linux-musl.tar.gz`,
            label: 'Linux ARM64 static (.tar.gz)',
        },
        cliWinX64: {
            filename: 'telpora-x86_64-pc-windows-msvc.zip',
            href: `${downloadBase}/telpora-x86_64-pc-windows-msvc.zip`,
            label: 'Windows x64 CLI (.zip)',
        },
        checksums: {
            href: `${downloadBase}/SHA256SUMS.txt`,
        },
    };

    const activeMacDmg = macArch === 'arm64' ? assets.macArmDmg : assets.macIntelDmg;
    const activeMacCli = macArch === 'arm64' ? assets.cliMacArm : assets.cliMacIntel;
    const activeLinuxCli = linuxArch === 'arm64' ? assets.cliLinuxArm64 : assets.cliLinuxX64;

    const detectedSummary = !device.detected
        ? `Release ${releaseTag}`
        : device.os === 'macos'
          ? device.uncertainMacArch
              ? `Detected macOS · Release ${releaseTag}`
              : `Detected macOS (${device.arch === 'arm64' ? 'Apple Silicon' : 'Intel'}) · ${releaseTag}`
          : device.os === 'windows'
            ? `Detected Windows (x64) · ${releaseTag}`
            : `Detected Linux (${device.arch === 'arm64' ? 'ARM64' : 'x86_64'}) · ${releaseTag}`;

    return (
        <section id="downloads" className={compactHeader ? 'scroll-mt-20' : 'scroll-mt-20 py-20 sm:py-28'}>
            <div className={compactHeader ? '' : 'mx-auto max-w-6xl px-4 sm:px-6'}>
                {!compactHeader ? (
                    <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                        <div className="max-w-2xl">
                            <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
                                {detectedSummary}
                            </p>
                            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                                Built for your machine.
                                <span className="block font-light text-muted-foreground">
                                    Native app or single binary.
                                </span>
                            </h2>
                        </div>

                        <a
                            href={tagPageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
                        >
                            Release notes &amp; all assets
                            <ArrowUpRight className="size-4" />
                        </a>
                    </div>
                ) : (
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                        <p className="font-mono text-xs text-muted-foreground">{detectedSummary}</p>
                        <a
                            href={tagPageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                        >
                            All GitHub release assets
                            <ArrowUpRight className="size-3.5" />
                        </a>
                    </div>
                )}

                <Tabs
                    value={selectedOs}
                    onValueChange={(value) => {
                        if (value === 'macos' || value === 'windows' || value === 'linux') {
                            setSelectedOs(value);
                        }
                    }}
                    className="gap-6"
                >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <TabsList className="h-10 bg-muted/80 p-1">
                            <TabsTrigger value="macos" className="gap-2 px-4">
                                <BrandIcon name="apple" alt="macOS" className="size-3.5" />
                                macOS
                                {device.detected && device.os === 'macos' ? (
                                    <span className="size-1.5 rounded-full bg-success-solid" aria-label="Your device" />
                                ) : null}
                            </TabsTrigger>
                            <TabsTrigger value="windows" className="gap-2 px-4">
                                <BrandIcon name="windows" alt="Windows" className="size-3.5" />
                                Windows
                                {device.detected && device.os === 'windows' ? (
                                    <span className="size-1.5 rounded-full bg-success-solid" aria-label="Your device" />
                                ) : null}
                            </TabsTrigger>
                            <TabsTrigger value="linux" className="gap-2 px-4">
                                <BrandIcon name="linux-tux" alt="Linux" className="size-3.5" />
                                Linux
                                {device.detected && device.os === 'linux' ? (
                                    <span className="size-1.5 rounded-full bg-success-solid" aria-label="Your device" />
                                ) : null}
                            </TabsTrigger>
                        </TabsList>

                        <a
                            href={assets.checksums.href}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground"
                        >
                            <FileArchive className="size-3.5" />
                            SHA256SUMS.txt
                            <ArrowUpRight className="size-3" />
                        </a>
                    </div>

                    <TabsContent value="macos">
                        <div className="grid gap-6 lg:grid-cols-2">
                            <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
                                <div>
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div>
                                            <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                                Desktop Workbench
                                            </p>
                                            <h3 className="mt-1 text-xl font-semibold text-foreground">
                                                Telpora for macOS
                                            </h3>
                                        </div>
                                        <div className="inline-flex rounded-full border border-border bg-muted/50 p-0.5">
                                            <button
                                                type="button"
                                                onClick={() => setMacArch('arm64')}
                                                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                                                    macArch === 'arm64'
                                                        ? 'bg-background text-foreground shadow-xs'
                                                        : 'text-muted-foreground hover:text-foreground'
                                                }`}
                                            >
                                                Apple Silicon
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setMacArch('x64')}
                                                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                                                    macArch === 'x64'
                                                        ? 'bg-background text-foreground shadow-xs'
                                                        : 'text-muted-foreground hover:text-foreground'
                                                }`}
                                            >
                                                Intel
                                            </button>
                                        </div>
                                    </div>

                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        Menu bar tray, multi-view traffic inspector, live breakpoints, and bundled{' '}
                                        <code className="font-mono text-xs text-foreground">telpora</code> sidecar.
                                        Requires macOS 12 Monterey or newer.
                                    </p>

                                    <div className="mt-5 flex flex-wrap items-center gap-4">
                                        <Button size="lg" nativeButton={false} render={<a href={activeMacDmg.href} />}>
                                            <Download className="size-4" />
                                            Download {activeMacDmg.shortLabel} (.dmg)
                                        </Button>
                                        <a
                                            href={macArch === 'arm64' ? assets.macIntelDmg.href : assets.macArmDmg.href}
                                            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                                        >
                                            Switch to {macArch === 'arm64' ? 'Intel (.dmg)' : 'Apple Silicon (.dmg)'}
                                        </a>
                                    </div>
                                    <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                                        {activeMacDmg.filename}
                                    </p>

                                    <div className="mt-5">
                                        <CopyCommandBox
                                            label="Recommended on macOS · Homebrew Cask"
                                            command={BREW_CASK_CMD}
                                            note="Clears the macOS quarantine attribute automatically on install so Telpora.app launches immediately."
                                        />
                                    </div>
                                </div>

                                <div className="mt-5 rounded-xl border border-border bg-muted/35 p-3.5 text-xs leading-relaxed text-muted-foreground">
                                    <p className="font-medium text-foreground">Direct .dmg Gatekeeper note</p>
                                    <p className="mt-1">
                                        Alpha builds are not yet Apple-notarized. If macOS reports the app as damaged
                                        after dragging from the .dmg, run once in Terminal:
                                    </p>
                                    <code className="mt-1.5 inline-block rounded bg-background px-2 py-1 font-mono text-[11px] text-foreground">
                                        {XATTR_FIX_CMD}
                                    </code>
                                </div>
                            </div>

                            <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
                                <div>
                                    <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                        Terminal CLI
                                    </p>
                                    <h3 className="mt-1 text-xl font-semibold text-foreground">
                                        telpora CLI for macOS
                                    </h3>
                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        Single native Rust binary with embedded Local Web Inspector UI on{' '}
                                        <code className="font-mono text-xs text-foreground">127.0.0.1:4040</code> and
                                        built-in MCP server.
                                    </p>

                                    <div className="mt-5 space-y-3">
                                        <CopyCommandBox label="Homebrew Formula" command={BREW_CLI_CMD} />
                                        <CopyCommandBox label="Shell Installer" command={CURL_INSTALL_CMD} />
                                    </div>
                                </div>

                                <div className="mt-6 border-t border-border pt-4">
                                    <p className="mb-2.5 text-xs text-muted-foreground">Direct binary archives</p>
                                    <div className="flex flex-wrap gap-2">
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            nativeButton={false}
                                            render={<a href={activeMacCli.href} />}
                                        >
                                            <Download className="size-3.5" />
                                            {activeMacCli.label}
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            nativeButton={false}
                                            render={
                                                <a
                                                    href={
                                                        macArch === 'arm64'
                                                            ? assets.cliMacIntel.href
                                                            : assets.cliMacArm.href
                                                    }
                                                />
                                            }
                                        >
                                            <Download className="size-3.5" />
                                            {macArch === 'arm64' ? assets.cliMacIntel.label : assets.cliMacArm.label}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </TabsContent>

                    <TabsContent value="windows">
                        <div className="grid gap-6 lg:grid-cols-2">
                            <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
                                <div>
                                    <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                        Desktop Workbench
                                    </p>
                                    <h3 className="mt-1 text-xl font-semibold text-foreground">
                                        Telpora for Windows (x64)
                                    </h3>
                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        Native Windows 10 &amp; 11 Desktop Workbench with system tray controls, tunnel
                                        stacks, and bundled{' '}
                                        <code className="font-mono text-xs text-foreground">telpora.exe</code> sidecar.
                                    </p>

                                    <div className="mt-5">
                                        <Button
                                            size="lg"
                                            nativeButton={false}
                                            render={<a href={assets.winSetup.href} />}
                                        >
                                            <Download className="size-4" />
                                            Download Windows Installer (.exe)
                                        </Button>
                                        <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                                            {assets.winSetup.filename} · x86_64 NSIS Setup
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-6 rounded-xl border border-border bg-muted/35 p-3.5 text-xs leading-relaxed text-muted-foreground">
                                    If Windows SmartScreen prompts on an early alpha build, choose{' '}
                                    <strong className="text-foreground">More info → Run anyway</strong> or verify the
                                    download against <code className="font-mono text-foreground">SHA256SUMS.txt</code>.
                                </div>
                            </div>

                            <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
                                <div>
                                    <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                        Terminal CLI
                                    </p>
                                    <h3 className="mt-1 text-xl font-semibold text-foreground">
                                        telpora.exe for Windows (x64)
                                    </h3>
                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        Standalone Windows binary archive with zero runtime dependencies. Extract into a
                                        directory on your{' '}
                                        <code className="font-mono text-xs text-foreground">PATH</code>.
                                    </p>

                                    <div className="mt-5">
                                        <Button
                                            variant="outline"
                                            size="lg"
                                            nativeButton={false}
                                            render={<a href={assets.cliWinX64.href} />}
                                        >
                                            <Download className="size-4" />
                                            Download {assets.cliWinX64.label}
                                        </Button>
                                        <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                                            {assets.cliWinX64.filename}
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-6">
                                    <CopyCommandBox
                                        label="PowerShell verification"
                                        command="telpora.exe --version && telpora.exe login"
                                    />
                                </div>
                            </div>
                        </div>
                    </TabsContent>

                    <TabsContent value="linux">
                        <div className="grid gap-6 lg:grid-cols-2">
                            <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
                                <div>
                                    <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                        Desktop Workbench
                                    </p>
                                    <h3 className="mt-1 text-xl font-semibold text-foreground">
                                        Telpora for Linux (x86_64)
                                    </h3>
                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        Run the universal AppImage on any distribution, or install native{' '}
                                        <code className="font-mono text-xs text-foreground">.deb</code> and{' '}
                                        <code className="font-mono text-xs text-foreground">.rpm</code> packages.
                                    </p>

                                    <div className="mt-5 flex flex-wrap gap-2.5">
                                        <Button
                                            size="lg"
                                            nativeButton={false}
                                            render={<a href={assets.linuxAppImage.href} />}
                                        >
                                            <Download className="size-4" />
                                            Download AppImage
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="lg"
                                            nativeButton={false}
                                            render={<a href={assets.linuxDeb.href} />}
                                        >
                                            .deb
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="lg"
                                            nativeButton={false}
                                            render={<a href={assets.linuxRpm.href} />}
                                        >
                                            .rpm
                                        </Button>
                                    </div>

                                    <p className="mt-2.5 font-mono text-[11px] text-muted-foreground">
                                        {assets.linuxAppImage.filename}
                                    </p>
                                </div>

                                <div className="mt-6">
                                    <CopyCommandBox
                                        label="Run AppImage"
                                        command={`chmod +x ${assets.linuxAppImage.filename} && ./${assets.linuxAppImage.filename}`}
                                    />
                                </div>
                            </div>

                            <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:p-7">
                                <div>
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div>
                                            <p className="text-xs uppercase tracking-wider text-muted-foreground">
                                                Terminal CLI
                                            </p>
                                            <h3 className="mt-1 text-xl font-semibold text-foreground">
                                                Static musl CLI for Linux
                                            </h3>
                                        </div>
                                        <div className="inline-flex rounded-full border border-border bg-muted/50 p-0.5">
                                            <button
                                                type="button"
                                                onClick={() => setLinuxArch('x64')}
                                                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                                                    linuxArch === 'x64'
                                                        ? 'bg-background text-foreground shadow-xs'
                                                        : 'text-muted-foreground hover:text-foreground'
                                                }`}
                                            >
                                                x86_64
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setLinuxArch('arm64')}
                                                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                                                    linuxArch === 'arm64'
                                                        ? 'bg-background text-foreground shadow-xs'
                                                        : 'text-muted-foreground hover:text-foreground'
                                                }`}
                                            >
                                                ARM64
                                            </button>
                                        </div>
                                    </div>

                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        Zero-dependency static musl builds suited for Docker containers, CI runners,
                                        headless Linux servers, and ARM64 nodes.
                                    </p>

                                    <div className="mt-5 space-y-3">
                                        <CopyCommandBox label="Shell Installer" command={CURL_INSTALL_CMD} />
                                        <CopyCommandBox label="Homebrew on Linux" command={BREW_CLI_CMD} />
                                    </div>
                                </div>

                                <div className="mt-6 border-t border-border pt-4">
                                    <div className="flex flex-wrap gap-2">
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            nativeButton={false}
                                            render={<a href={activeLinuxCli.href} />}
                                        >
                                            <Download className="size-3.5" />
                                            {activeLinuxCli.label}
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            nativeButton={false}
                                            render={
                                                <a
                                                    href={
                                                        linuxArch === 'x64'
                                                            ? assets.cliLinuxArm64.href
                                                            : assets.cliLinuxX64.href
                                                    }
                                                />
                                            }
                                        >
                                            <Download className="size-3.5" />
                                            {linuxArch === 'x64'
                                                ? assets.cliLinuxArm64.label
                                                : assets.cliLinuxX64.label}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </TabsContent>
                </Tabs>
            </div>
        </section>
    );
}

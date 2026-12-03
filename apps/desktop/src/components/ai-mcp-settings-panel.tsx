import {
    BookOpen,
    Check,
    Copy,
    Cpu,
    FileCode2,
    KeyRound,
    Loader2,
    Plug,
    Sparkles,
    Terminal,
    Trash2,
    Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@telpora/ui/dialog';
import { Input } from '@telpora/ui/input';
import { Switch } from '@telpora/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import { AppSelect } from '@/components/app-select';
import {
    aiConfigGet,
    aiConfigSave,
    aiInstallSkill,
    aiMcpClientInstall,
    aiMcpClientUninstall,
    aiMcpClientsDetect,
    aiSkillStatus,
    aiTestConnection,
    aiUninstallSkill,
    copyToClipboard,
} from '@/lib/tauri';
import type { AgentSkillStatus, AiCopilotConfig, McpClientStatus } from '@/lib/types';

const PROVIDER_OPTIONS = [
    { value: 'ollama', label: 'Ollama (Local)' },
    { value: 'lmstudio', label: 'LM Studio (Local)' },
    { value: 'openai', label: 'OpenAI' },
    { value: 'anthropic', label: 'Anthropic Claude' },
    { value: 'gemini', label: 'Google Gemini' },
    { value: 'openrouter', label: 'OpenRouter' },
];

const PROVIDER_DEFAULTS: Record<string, { baseUrl: string; model: string; needsKey: boolean }> = {
    ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2', needsKey: false },
    lmstudio: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model', needsKey: false },
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', needsKey: true },
    anthropic: { baseUrl: 'https://api.anthropic.com', model: 'claude-3-5-haiku-latest', needsKey: true },
    gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash', needsKey: true },
    openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-3.5-haiku', needsKey: true },
};

export function AiMcpSettingsPanel() {
    const [config, setConfig] = useState<AiCopilotConfig>({
        enabled: false,
        provider: 'ollama',
        base_url: 'http://127.0.0.1:11434/v1',
        model: 'llama3.2',
        has_api_key: false,
        mcp_read_only: false,
        mcp_include_secrets: false,
    });
    const [apiKeyInput, setApiKeyInput] = useState('');
    const [clients, setClients] = useState<McpClientStatus[]>([]);
    const [skillStatus, setSkillStatus] = useState<AgentSkillStatus | null>(null);
    const [skillModalOpen, setSkillModalOpen] = useState(false);
    const [customGuideOpen, setCustomGuideOpen] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        try {
            const [cfg, detected, skill] = await Promise.all([
                aiConfigGet(),
                aiMcpClientsDetect(),
                aiSkillStatus(true),
            ]);
            if (cfg && typeof cfg.provider === 'string') setConfig(cfg);
            if (Array.isArray(detected)) setClients(detected);
            if (skill && typeof skill.path === 'string') setSkillStatus(skill);
        } catch {
            // Keep defaults
        }
    }, []);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    function handleProviderChange(provider: string) {
        const def = PROVIDER_DEFAULTS[provider] ?? PROVIDER_DEFAULTS.ollama;
        setConfig((prev) => ({
            ...prev,
            provider,
            base_url: def.baseUrl,
            model: def.model,
        }));
    }

    async function handleSaveConfig(clearKey = false) {
        setBusy('save-ai');
        try {
            const saved = await aiConfigSave({
                enabled: config.enabled,
                provider: config.provider,
                base_url: config.base_url,
                model: config.model,
                api_key: apiKeyInput.trim() || null,
                clear_api_key: clearKey,
                mcp_read_only: config.mcp_read_only,
                mcp_include_secrets: config.mcp_include_secrets,
            });
            setConfig(saved);
            setApiKeyInput('');
            toast.success(clearKey ? 'Cleared AI API key from Keychain' : 'Saved AI & MCP settings');
            const refreshed = await aiMcpClientsDetect(saved.mcp_read_only);
            if (Array.isArray(refreshed)) setClients(refreshed);
        } catch (err) {
            toast.error('Failed saving AI settings', { description: String(err) });
        } finally {
            setBusy(null);
        }
    }

    async function handleTestAi() {
        setBusy('test-ai');
        try {
            const res = await aiTestConnection();
            toast.success('AI Copilot connected', { description: res });
        } catch (err) {
            toast.error('AI connection failed', { description: String(err) });
        } finally {
            setBusy(null);
        }
    }

    async function handleInstallClient(client: McpClientStatus) {
        setBusy(`mcp-${client.id}`);
        try {
            await aiMcpClientInstall(client.id, config.mcp_read_only);
            toast.success(`Installed Telpora MCP in ${client.name}`, {
                description: `Restart ${client.name} to activate all 20 Telpora MCP tools.`,
            });
            await refresh();
        } catch (err) {
            toast.error(`Failed installing MCP for ${client.name}`, { description: String(err) });
        } finally {
            setBusy(null);
        }
    }

    async function handleUninstallClient(client: McpClientStatus) {
        setBusy(`mcp-${client.id}`);
        try {
            await aiMcpClientUninstall(client.id);
            toast.info(`Removed Telpora MCP from ${client.name}`);
            await refresh();
        } catch (err) {
            toast.error(`Failed removing MCP from ${client.name}`, { description: String(err) });
        } finally {
            setBusy(null);
        }
    }

    async function handleOpenSkillModal() {
        setSkillModalOpen(true);
        try {
            const latest = await aiSkillStatus(true);
            if (latest && typeof latest.path === 'string') setSkillStatus(latest);
        } catch {
            // Keep cached status
        }
    }

    async function handleConfirmInstallSkill() {
        setBusy('skill-install');
        try {
            const updated = await aiInstallSkill(true);
            setSkillStatus(updated);
            toast.success('Installed Telpora Agent Skill', { description: updated.path });
            setSkillModalOpen(false);
        } catch (err) {
            toast.error('Failed installing Agent Skill', { description: String(err) });
        } finally {
            setBusy(null);
        }
    }

    async function handleUninstallSkill() {
        setBusy('skill-uninstall');
        try {
            const updated = await aiUninstallSkill(true);
            setSkillStatus(updated);
            toast.info('Uninstalled Telpora Agent Skill', { description: updated.path });
            setSkillModalOpen(false);
        } catch (err) {
            toast.error('Failed uninstalling Agent Skill', { description: String(err) });
        } finally {
            setBusy(null);
        }
    }

    async function handleCopySnippet(id: string, text: string, label = 'Copied MCP config JSON') {
        await copyToClipboard(text);
        setCopiedId(id);
        toast.success(label);
        window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    }

    const needsKey = PROVIDER_DEFAULTS[config.provider]?.needsKey ?? true;
    const mcpArgs = [
        'mcp',
        ...(config.mcp_read_only ? ['--read-only'] : []),
        ...(config.mcp_include_secrets ? ['--include-secrets'] : []),
    ];
    const mcpFullCommand = `telpora ${mcpArgs.join(' ')}`;
    const customStdioJson = JSON.stringify(
        {
            mcpServers: {
                telpora: {
                    command: 'telpora',
                    args: mcpArgs,
                },
            },
        },
        null,
        2,
    );
    const customHttpCommand = `telpora ${[...mcpArgs, '--http', '127.0.0.1:4041'].join(' ')}`;
    const customHttpUrl = 'http://127.0.0.1:4041/mcp';
    const customHttpJson = JSON.stringify(
        {
            mcpServers: {
                telpora: {
                    url: customHttpUrl,
                },
            },
        },
        null,
        2,
    );

    return (
        <div className="space-y-5">
            {/* Local MCP Server Hub */}
            <div className="rounded-2xl bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                            <Plug className="size-[18px]" />
                        </div>
                        <div>
                            <h3 className="text-sm font-semibold text-foreground">MCP Server</h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                                Connect Antigravity, Claude Code, Cursor, Windsurf, VS Code, or any MCP client to
                                inspect live traffic, replay webhooks, and manage tunnels.
                            </p>
                        </div>
                    </div>
                    <Button
                        variant={skillStatus?.installed ? 'secondary' : 'outline'}
                        size="sm"
                        disabled={busy === 'skill-install' || busy === 'skill-uninstall'}
                        onClick={() => void handleOpenSkillModal()}
                    >
                        {skillStatus?.installed ? (
                            <Check className="size-3.5 text-success" />
                        ) : (
                            <Terminal className="size-3.5" />
                        )}
                        {skillStatus?.installed ? 'Agent SKILL.md Installed' : 'Install Agent SKILL.md'}
                    </Button>
                </div>

                {/* Security Guardrails */}
                <div className="grid gap-3 rounded-xl border border-border/60 bg-background/60 p-3.5 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <p className="text-xs font-medium text-foreground">Read-Only MCP Mode</p>
                            <p className="text-[11px] text-muted-foreground">
                                Allow traffic inspection only; block tunnel start/stop and rule edits.
                            </p>
                        </div>
                        <Switch
                            checked={config.mcp_read_only}
                            onCheckedChange={(v) => setConfig((prev) => ({ ...prev, mcp_read_only: v }))}
                        />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <p className="text-xs font-medium text-foreground">Redact Secrets by Default</p>
                            <p className="text-[11px] text-muted-foreground">
                                Mask Authorization, Cookie, and API keys before sending to LLMs.
                            </p>
                        </div>
                        <Switch
                            checked={!config.mcp_include_secrets}
                            onCheckedChange={(v) => setConfig((prev) => ({ ...prev, mcp_include_secrets: !v }))}
                        />
                    </div>
                </div>

                {/* 1-Click MCP Client Installer */}
                <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                    {clients.map((c) => {
                        const isBusy = busy === `mcp-${c.id}`;
                        return (
                            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-semibold text-foreground">{c.name}</span>
                                        {c.installed ? (
                                            <Badge variant="success" className="text-[10px]">
                                                Installed
                                            </Badge>
                                        ) : c.detected ? (
                                            <Badge variant="outline" className="text-[10px]">
                                                Detected
                                            </Badge>
                                        ) : (
                                            <Badge variant="secondary" className="text-[10px]">
                                                Not detected
                                            </Badge>
                                        )}
                                    </div>
                                    <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                                        {c.config_path}
                                    </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        title="Copy MCP JSON snippet"
                                        onClick={() => void handleCopySnippet(c.id, c.snippet)}
                                    >
                                        {copiedId === c.id ? (
                                            <Check className="size-3.5 text-success" />
                                        ) : (
                                            <Copy className="size-3.5" />
                                        )}
                                    </Button>
                                    {c.installed ? (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={isBusy}
                                            onClick={() => void handleUninstallClient(c)}
                                        >
                                            {isBusy ? (
                                                <Loader2 className="size-3.5 animate-spin" />
                                            ) : (
                                                <Trash2 className="size-3.5 text-destructive" />
                                            )}
                                            Remove
                                        </Button>
                                    ) : (
                                        <Button
                                            variant="default"
                                            size="sm"
                                            disabled={isBusy}
                                            onClick={() => void handleInstallClient(c)}
                                        >
                                            {isBusy && <Loader2 className="size-3.5 animate-spin" />}
                                            Install MCP
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}

                    {/* Universal Custom AI / Other MCP Clients Row */}
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/20 px-4 py-3">
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-foreground">
                                    Custom AI / Other MCP Clients
                                </span>
                                <Badge variant="outline" className="text-[10px]">
                                    Universal
                                </Badge>
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                                Zed, Cline, Roo Code, OpenCode, Continue, JetBrains AI, Goose, LangChain, or any MCP
                                host
                            </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                title="Copy Universal MCP JSON"
                                onClick={() =>
                                    void handleCopySnippet('custom-json', customStdioJson, 'Copied universal MCP JSON')
                                }
                            >
                                {copiedId === 'custom-json' ? (
                                    <Check className="size-3.5 text-success" />
                                ) : (
                                    <Copy className="size-3.5" />
                                )}
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => setCustomGuideOpen(true)}>
                                <BookOpen className="size-3.5" />
                                Setup Guide
                            </Button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Optional BYOK / Local Ollama AI Copilot */}
            <div className="rounded-2xl bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-amber-500">
                            <Sparkles className="size-[18px]" />
                        </div>
                        <div>
                            <h3 className="text-sm font-semibold text-foreground">AI Assistant</h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                                Use your own API key or a local Ollama / LM Studio model to explain failed requests and
                                generate mock rules. Keys stay in your OS Keychain.
                            </p>
                        </div>
                    </div>
                    <Switch
                        checked={config.enabled}
                        onCheckedChange={(v) => setConfig((prev) => ({ ...prev, enabled: v }))}
                    />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">Provider</span>
                        <AppSelect
                            value={config.provider}
                            onValueChange={handleProviderChange}
                            options={PROVIDER_OPTIONS}
                            aria-label="AI provider"
                        />
                    </div>
                    <label className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">Model</span>
                        <Input
                            value={config.model}
                            onChange={(e) => setConfig((prev) => ({ ...prev, model: e.target.value }))}
                            placeholder="llama3.2 / gpt-4.1-mini / gemini-2.5-flash"
                            className="font-mono text-xs"
                        />
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                        <span className="text-xs font-medium text-muted-foreground">Base URL</span>
                        <Input
                            value={config.base_url}
                            onChange={(e) => setConfig((prev) => ({ ...prev, base_url: e.target.value }))}
                            placeholder="http://127.0.0.1:11434/v1"
                            className="font-mono text-xs"
                        />
                    </label>
                    {needsKey && (
                        <div className="space-y-1 sm:col-span-2">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-muted-foreground">
                                    API Key (stored in OS Keychain)
                                </span>
                                {config.has_api_key && (
                                    <Badge variant="success" className="gap-1 text-[10px]">
                                        <KeyRound className="size-2.5" /> Saved in Keychain
                                    </Badge>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Input
                                    type="password"
                                    value={apiKeyInput}
                                    onChange={(e) => setApiKeyInput(e.target.value)}
                                    placeholder={
                                        config.has_api_key
                                            ? '•••••••••••••••• (leave blank to keep saved key)'
                                            : 'Paste provider API key…'
                                    }
                                    className="min-w-[200px] flex-1 font-mono text-xs"
                                />
                                {config.has_api_key && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={busy !== null}
                                        onClick={() => void handleSaveConfig(true)}
                                    >
                                        Clear Key
                                    </Button>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/50 pt-3">
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={busy !== null || !config.enabled}
                        onClick={() => void handleTestAi()}
                    >
                        {busy === 'test-ai' ? (
                            <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                            <Cpu className="size-3.5" />
                        )}
                        Test Connection
                    </Button>
                    <Button
                        variant="default"
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => void handleSaveConfig(false)}
                    >
                        {busy === 'save-ai' ? (
                            <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                            <Wrench className="size-3.5" />
                        )}
                        Save AI &amp; MCP Settings
                    </Button>
                </div>
            </div>

            {/* Agent SKILL.md Preview & Install/Uninstall Modal */}
            <Dialog open={skillModalOpen} onOpenChange={setSkillModalOpen}>
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <div className="flex items-center gap-2">
                            <FileCode2 className="size-4 text-primary" />
                            <DialogTitle>Telpora Agent Skill (SKILL.md)</DialogTitle>
                            {skillStatus?.installed ? (
                                <Badge variant="success" className="text-[10px]">
                                    Installed
                                </Badge>
                            ) : (
                                <Badge variant="secondary" className="text-[10px]">
                                    Not installed
                                </Badge>
                            )}
                        </div>
                        <DialogDescription>
                            Review the skill instructions before installing. AI coding agents (Antigravity, Claude Code,
                            Cursor, Windsurf) automatically read this file to use Telpora MCP tools and CLI commands.
                        </DialogDescription>
                    </DialogHeader>

                    <DialogBody className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/40 px-3 py-2">
                            <div className="min-w-0 flex-1">
                                <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                                    Install Path
                                </p>
                                <p className="truncate font-mono text-xs text-foreground">
                                    {skillStatus?.path ?? '~/.agents/skills/telpora/SKILL.md'}
                                </p>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                disabled={!skillStatus?.content}
                                onClick={() => {
                                    if (!skillStatus?.content) return;
                                    void handleCopySnippet('skill-md', skillStatus.content, 'Copied SKILL.md content');
                                }}
                            >
                                {copiedId === 'skill-md' ? (
                                    <Check className="size-3.5 text-success" />
                                ) : (
                                    <Copy className="size-3.5" />
                                )}
                                Copy
                            </Button>
                        </div>

                        <div className="overflow-hidden rounded-xl border border-border/70 bg-background">
                            <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-3 py-1.5">
                                <span className="font-mono text-[11px] font-medium text-muted-foreground">
                                    SKILL.md Preview
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                    {skillStatus?.content
                                        ? `${skillStatus.content.split('\n').length} lines`
                                        : 'Loading…'}
                                </span>
                            </div>
                            <pre className="max-h-[340px] overflow-auto p-3.5 font-mono text-[11px] leading-relaxed text-foreground whitespace-pre-wrap break-words">
                                {skillStatus?.content ?? 'Loading skill preview…'}
                            </pre>
                        </div>
                    </DialogBody>

                    <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
                        <div>
                            {skillStatus?.installed && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    disabled={busy === 'skill-install' || busy === 'skill-uninstall'}
                                    onClick={() => void handleUninstallSkill()}
                                >
                                    {busy === 'skill-uninstall' ? (
                                        <Loader2 className="size-3.5 animate-spin" />
                                    ) : (
                                        <Trash2 className="size-3.5" />
                                    )}
                                    Uninstall Skill
                                </Button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy === 'skill-install' || busy === 'skill-uninstall'}
                                onClick={() => setSkillModalOpen(false)}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="default"
                                size="sm"
                                disabled={busy === 'skill-install' || busy === 'skill-uninstall'}
                                onClick={() => void handleConfirmInstallSkill()}
                            >
                                {busy === 'skill-install' ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                    <Terminal className="size-3.5" />
                                )}
                                {skillStatus?.installed ? 'Reinstall / Update Skill' : 'Confirm & Install Skill'}
                            </Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Universal Custom AI Setup Guide Modal */}
            <Dialog open={customGuideOpen} onOpenChange={setCustomGuideOpen}>
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <div className="flex items-center gap-2">
                            <BookOpen className="size-4 text-primary" />
                            <DialogTitle>Connect Any Custom AI to Telpora</DialogTitle>
                            <Badge variant="outline" className="text-[10px]">
                                Universal MCP
                            </Badge>
                        </div>
                        <DialogDescription>
                            Add Telpora&apos;s 20 MCP tools, live resources, and workflow prompts to any MCP-compatible
                            IDE, CLI agent, or custom AI framework. Snippets automatically reflect your current
                            Read-Only &amp; Secret Redaction toggles.
                        </DialogDescription>
                    </DialogHeader>

                    <DialogBody className="space-y-4">
                        <Tabs defaultValue="json" className="w-full">
                            <TabsList className="grid w-full grid-cols-3">
                                <TabsTrigger value="json">MCP JSON (stdio)</TabsTrigger>
                                <TabsTrigger value="form">Command / Form</TabsTrigger>
                                <TabsTrigger value="http">HTTP Endpoint</TabsTrigger>
                            </TabsList>

                            <TabsContent value="json" className="mt-3 space-y-3">
                                <ol className="list-decimal space-y-1.5 pl-4 text-xs text-muted-foreground">
                                    <li>
                                        Make sure the <code className="font-mono text-foreground">telpora</code> CLI is
                                        installed on your <code className="font-mono text-foreground">PATH</code>{' '}
                                        (Settings → General → CLI Auto-Installer).
                                    </li>
                                    <li>
                                        Open your AI client&apos;s MCP config file (e.g.{' '}
                                        <code className="font-mono text-foreground">mcp.json</code>,{' '}
                                        <code className="font-mono text-foreground">settings.json</code>, or{' '}
                                        <code className="font-mono text-foreground">config.json</code>) and add the
                                        snippet below.
                                    </li>
                                    <li>
                                        Restart or reload the AI client — Telpora&apos;s tools will appear
                                        automatically.
                                    </li>
                                </ol>

                                <div className="overflow-hidden rounded-xl border border-border/70 bg-background">
                                    <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-3 py-1.5">
                                        <span className="font-mono text-[11px] font-medium text-muted-foreground">
                                            mcp.json
                                        </span>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-6 px-2 text-[11px]"
                                            onClick={() =>
                                                void handleCopySnippet(
                                                    'guide-stdio-json',
                                                    customStdioJson,
                                                    'Copied MCP JSON config',
                                                )
                                            }
                                        >
                                            {copiedId === 'guide-stdio-json' ? (
                                                <Check className="size-3 text-success" />
                                            ) : (
                                                <Copy className="size-3" />
                                            )}
                                            Copy JSON
                                        </Button>
                                    </div>
                                    <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-foreground">
                                        {customStdioJson}
                                    </pre>
                                </div>
                            </TabsContent>

                            <TabsContent value="form" className="mt-3 space-y-3">
                                <p className="text-xs text-muted-foreground">
                                    For AI apps with a GUI form (Goose, Raycast, Cherry Studio, LM Studio, JetBrains
                                    AI), enter these exact values:
                                </p>
                                <div className="divide-y divide-border/60 rounded-xl border border-border/70 bg-background">
                                    {[
                                        { id: 'form-transport', label: 'Transport', value: 'stdio' },
                                        { id: 'form-cmd', label: 'Command', value: 'telpora' },
                                        { id: 'form-args', label: 'Arguments', value: mcpArgs.join(' ') },
                                        { id: 'form-full', label: 'Full Command', value: mcpFullCommand },
                                    ].map((row) => (
                                        <div
                                            key={row.id}
                                            className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                                                    {row.label}
                                                </p>
                                                <p className="truncate font-mono text-xs text-foreground">
                                                    {row.value}
                                                </p>
                                            </div>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                onClick={() =>
                                                    void handleCopySnippet(row.id, row.value, `Copied ${row.label}`)
                                                }
                                            >
                                                {copiedId === row.id ? (
                                                    <Check className="size-3.5 text-success" />
                                                ) : (
                                                    <Copy className="size-3.5" />
                                                )}
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            </TabsContent>

                            <TabsContent value="http" className="mt-3 space-y-3">
                                <p className="text-xs text-muted-foreground">
                                    For web-based agents, LangChain, Vercel AI SDK, OpenAI Agents SDK, n8n, or Dify,
                                    start Telpora in Streamable HTTP mode and connect to the local URL:
                                </p>

                                <div className="space-y-2.5">
                                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background px-3.5 py-2.5">
                                        <div className="min-w-0">
                                            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                                                1. Start Local HTTP MCP Server
                                            </p>
                                            <p className="truncate font-mono text-xs text-foreground">
                                                {customHttpCommand}
                                            </p>
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            onClick={() =>
                                                void handleCopySnippet(
                                                    'guide-http-cmd',
                                                    customHttpCommand,
                                                    'Copied HTTP MCP start command',
                                                )
                                            }
                                        >
                                            {copiedId === 'guide-http-cmd' ? (
                                                <Check className="size-3.5 text-success" />
                                            ) : (
                                                <Copy className="size-3.5" />
                                            )}
                                        </Button>
                                    </div>

                                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background px-3.5 py-2.5">
                                        <div className="min-w-0">
                                            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                                                2. Streamable HTTP Endpoint URL
                                            </p>
                                            <p className="truncate font-mono text-xs text-foreground">
                                                {customHttpUrl}
                                            </p>
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            onClick={() =>
                                                void handleCopySnippet(
                                                    'guide-http-url',
                                                    customHttpUrl,
                                                    'Copied MCP endpoint URL',
                                                )
                                            }
                                        >
                                            {copiedId === 'guide-http-url' ? (
                                                <Check className="size-3.5 text-success" />
                                            ) : (
                                                <Copy className="size-3.5" />
                                            )}
                                        </Button>
                                    </div>

                                    <div className="overflow-hidden rounded-xl border border-border/70 bg-background">
                                        <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-3 py-1.5">
                                            <span className="font-mono text-[11px] font-medium text-muted-foreground">
                                                HTTP Client JSON
                                            </span>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-6 px-2 text-[11px]"
                                                onClick={() =>
                                                    void handleCopySnippet(
                                                        'guide-http-json',
                                                        customHttpJson,
                                                        'Copied HTTP MCP JSON',
                                                    )
                                                }
                                            >
                                                {copiedId === 'guide-http-json' ? (
                                                    <Check className="size-3 text-success" />
                                                ) : (
                                                    <Copy className="size-3" />
                                                )}
                                                Copy JSON
                                            </Button>
                                        </div>
                                        <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-foreground">
                                            {customHttpJson}
                                        </pre>
                                    </div>
                                </div>
                            </TabsContent>
                        </Tabs>

                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2.5">
                            <p className="text-[11px] text-muted-foreground">
                                Using an AI without native MCP? Copy{' '}
                                <code className="font-mono text-foreground">SKILL.md</code> into its System Prompt,{' '}
                                <code className="font-mono text-foreground">AGENTS.md</code>, or{' '}
                                <code className="font-mono text-foreground">CLAUDE.md</code>.
                            </p>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 shrink-0 text-xs"
                                onClick={() => {
                                    setCustomGuideOpen(false);
                                    void handleOpenSkillModal();
                                }}
                            >
                                <FileCode2 className="size-3" />
                                Preview SKILL.md
                            </Button>
                        </div>
                    </DialogBody>

                    <DialogFooter>
                        <Button variant="default" size="sm" onClick={() => setCustomGuideOpen(false)}>
                            Done
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

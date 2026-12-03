import { Check, Copy, ExternalLink, QrCode } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@telpora/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@telpora/ui/dialog';
import { copyToClipboard, openExternalUrl, tunnelsQrSvg } from '@/lib/tauri';

interface QrModalProps {
    url: string | null;
    onClose: () => void;
}

export function QrModal({ url, onClose }: QrModalProps) {
    const [svg, setSvg] = useState<string>('');
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!url) {
            setSvg('');
            return;
        }
        let cancelled = false;
        tunnelsQrSvg(url)
            .then((rendered) => {
                if (!cancelled) setSvg(rendered);
            })
            .catch(() => {
                if (!cancelled) setSvg('');
            });
        return () => {
            cancelled = true;
        };
    }, [url]);

    async function handleCopy() {
        if (!url) return;
        await copyToClipboard(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
    }

    return (
        <Dialog open={Boolean(url)} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-sm">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <QrCode className="size-4 text-brand-accent" />
                        Mobile Preview QR Code
                    </DialogTitle>
                    <DialogDescription>Scan with your phone camera to open this tunnel immediately.</DialogDescription>
                </DialogHeader>

                <div className="flex flex-col items-center gap-3 py-2">
                    <div className="flex size-56 items-center justify-center rounded-xl border border-border bg-white p-3 shadow-xs">
                        {svg ? (
                            <div
                                className="size-full [&>svg]:size-full"
                                // QR SVG is generated locally by crates/client-core qrcode renderer.
                                dangerouslySetInnerHTML={{ __html: svg }}
                            />
                        ) : (
                            <span className="text-xs text-muted-foreground">Generating QR…</span>
                        )}
                    </div>
                    {url && (
                        <code className="selectable w-full truncate rounded-md border border-border bg-muted px-2.5 py-1.5 text-center font-mono text-[11px] text-foreground">
                            {url}
                        </code>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" size="sm" onClick={handleCopy}>
                        {copied ? <Check className="size-3.5 text-brand-accent" /> : <Copy className="size-3.5" />}
                        {copied ? 'Copied' : 'Copy URL'}
                    </Button>
                    {url && (
                        <Button variant="default" size="sm" onClick={() => openExternalUrl(url)}>
                            <ExternalLink className="size-3.5" />
                            Open in Browser
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

import { Link } from '@inertiajs/react';
import { Button } from '@telpora/ui/button';
import { ArrowRight, Download } from 'lucide-react';

interface ClosingCtaBandProps {
    title?: string;
    description?: string;
    secondaryHref?: string;
    secondaryLabel?: string;
}

export function ClosingCtaBand({
    title = 'Start tunneling in under a minute.',
    description = 'Install the native Desktop Workbench or single-binary CLI on macOS, Windows, or Linux — cloud-managed or self-hosted.',
    secondaryHref = '/docs/getting-started/quickstart',
    secondaryLabel = 'Read Quickstart',
}: ClosingCtaBandProps) {
    return (
        <section className="border-t border-border py-16 sm:py-20">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-border bg-card p-7 sm:flex-row sm:items-center sm:p-9">
                    <div className="max-w-2xl">
                        <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{title}</h2>
                        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button size="lg" nativeButton={false} render={<Link href="/download" />}>
                            <Download className="size-4" />
                            Download Telpora
                        </Button>
                        <Button variant="outline" size="lg" nativeButton={false} render={<Link href={secondaryHref} />}>
                            {secondaryLabel}
                            <ArrowRight className="size-4" />
                        </Button>
                    </div>
                </div>
            </div>
        </section>
    );
}

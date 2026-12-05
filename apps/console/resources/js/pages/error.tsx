import { Head, Link } from '@inertiajs/react';
import { TelporaMark } from '@telpora/ui/app-shell';
import { ArrowLeft } from 'lucide-react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@telpora/ui/card';

interface ErrorPageProps {
    error: {
        status: number;
        message: string;
    };
}

const TITLES: Record<number, string> = {
    403: 'Access denied',
    404: 'Page not found',
    419: 'Session expired',
    429: 'Too many requests',
    500: 'Server error',
    503: 'Service unavailable',
};

export default function ErrorPage({ error }: ErrorPageProps) {
    const title = TITLES[error.status] ?? 'Unexpected error';

    return (
        <>
            <Head title={`${error.status} — ${title}`} />

            <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background px-6 py-16 text-foreground">
                <Link
                    href="/"
                    className="inline-flex items-baseline gap-2 text-foreground transition-opacity hover:opacity-80"
                >
                    <TelporaMark className="h-5 w-9 translate-y-[2px]" />
                    <span className="text-[17px] font-semibold tracking-tight lowercase">telpora</span>
                </Link>

                <Card className="w-full max-w-md">
                    <CardHeader>
                        <div className="mb-2">
                            <Badge variant={error.status >= 500 ? 'destructive' : 'secondary'} className="font-mono">
                                HTTP {error.status}
                            </Badge>
                        </div>
                        <CardTitle className="text-xl">{title}</CardTitle>
                        <CardDescription>
                            {error.message || 'The requested resource could not be loaded.'}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="text-xs text-muted-foreground">
                        Verify the address or return to the Telpora home screen.
                    </CardContent>
                    <CardFooter>
                        <Button render={<Link href="/" />} nativeButton={false} variant="default" size="sm">
                            <ArrowLeft className="size-3.5" />
                            Return home
                        </Button>
                    </CardFooter>
                </Card>
            </main>
        </>
    );
}

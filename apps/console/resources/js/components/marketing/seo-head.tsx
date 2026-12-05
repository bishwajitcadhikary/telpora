import { Head } from '@inertiajs/react';

interface SeoHeadProps {
    title: string;
    description: string;
    path?: string;
    type?: 'website' | 'article';
    appHost?: string;
    jsonLd?: Record<string, unknown>;
}

export function SeoHead({ title, description, path = '/', type = 'website', appHost, jsonLd }: SeoHeadProps) {
    const fullTitle = title.includes('Telpora') ? title : `${title} — Telpora`;
    const canonicalHost = appHost && !appHost.includes('localhost') ? `https://${appHost}` : null;
    const canonicalUrl = canonicalHost ? `${canonicalHost}${path}` : null;
    const ogImageUrl = canonicalHost ? `${canonicalHost}/og-image.png` : '/og-image.png';

    return (
        <Head title={fullTitle}>
            <meta head-key="description" name="description" content={description} />
            <meta head-key="og:title" property="og:title" content={fullTitle} />
            <meta head-key="og:description" property="og:description" content={description} />
            <meta head-key="og:type" property="og:type" content={type} />
            <meta head-key="og:image" property="og:image" content={ogImageUrl} />
            <meta head-key="og:image:width" property="og:image:width" content="1200" />
            <meta head-key="og:image:height" property="og:image:height" content="630" />
            <meta head-key="twitter:card" name="twitter:card" content="summary_large_image" />
            <meta head-key="twitter:title" name="twitter:title" content={fullTitle} />
            <meta head-key="twitter:description" name="twitter:description" content={description} />
            <meta head-key="twitter:image" name="twitter:image" content={ogImageUrl} />
            {canonicalUrl ? (
                <>
                    <link head-key="canonical" rel="canonical" href={canonicalUrl} />
                    <meta head-key="og:url" property="og:url" content={canonicalUrl} />
                </>
            ) : null}
            {jsonLd ? (
                <script head-key="json-ld" type="application/ld+json">
                    {JSON.stringify(jsonLd)}
                </script>
            ) : null}
        </Head>
    );
}

export function base64urlToBuffer(base64url: string): ArrayBuffer {
    const padding = '='.repeat((4 - (base64url.length % 4)) % 4);
    const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/');
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
}

export function bufferToBase64url(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function csrfToken(): string {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]');
    if (meta?.content) return meta.content;
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
}

export async function registerPasskeyInBrowser(name: string): Promise<void> {
    if (!window.PublicKeyCredential || !navigator.credentials) {
        throw new Error('Passkeys are not supported in this browser.');
    }

    const startRes = await fetch('/settings/security/passkeys/register/start', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': csrfToken(),
            'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
    });

    if (!startRes.ok) {
        throw new Error('Unable to start passkey registration.');
    }

    const data = await startRes.json();
    const pub = data.publicKey;
    const publicKey: PublicKeyCredentialCreationOptions = {
        ...pub,
        challenge: base64urlToBuffer(pub.challenge),
        user: {
            ...pub.user,
            id: base64urlToBuffer(pub.user.id),
        },
        excludeCredentials: (pub.excludeCredentials ?? []).map(
            (cred: { id: string; type: PublicKeyCredentialType }) => ({
                ...cred,
                id: base64urlToBuffer(cred.id),
            }),
        ),
    };

    const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
    if (!credential) {
        throw new Error('Passkey registration was cancelled.');
    }

    const attestation = credential.response as AuthenticatorAttestationResponse;
    const finishRes = await fetch('/settings/security/passkeys/register/finish', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': csrfToken(),
            'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
        body: JSON.stringify({
            name: name.trim() || 'Security Key',
            credential: {
                id: credential.id,
                rawId: bufferToBase64url(credential.rawId),
                type: credential.type,
                response: {
                    attestationObject: bufferToBase64url(attestation.attestationObject),
                    clientDataJSON: bufferToBase64url(attestation.clientDataJSON),
                },
            },
        }),
    });

    if (!finishRes.ok) {
        const body = await finishRes.json().catch(() => ({}));
        throw new Error(body.error || body.message || 'Passkey verification failed.');
    }
}

export async function loginWithPasskeyInBrowser(email: string): Promise<string> {
    if (!window.PublicKeyCredential || !navigator.credentials) {
        throw new Error('Passkeys are not supported in this browser.');
    }

    const startRes = await fetch('/auth/passkeys/login/start', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': csrfToken(),
            'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
        body: JSON.stringify({ email }),
    });

    if (!startRes.ok) {
        const body = await startRes.json().catch(() => ({}));
        throw new Error(body.error || body.message || 'No passkey found for this email.');
    }

    const data = await startRes.json();
    const pub = data.publicKey;
    const publicKey: PublicKeyCredentialRequestOptions = {
        ...pub,
        challenge: base64urlToBuffer(pub.challenge),
        allowCredentials: (pub.allowCredentials ?? []).map((cred: { id: string; type: PublicKeyCredentialType }) => ({
            ...cred,
            id: base64urlToBuffer(cred.id),
        })),
    };

    const credential = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
    if (!credential) {
        throw new Error('Passkey sign-in was cancelled.');
    }

    const assertion = credential.response as AuthenticatorAssertionResponse;
    const finishRes = await fetch('/auth/passkeys/login/finish', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': csrfToken(),
            'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
        body: JSON.stringify({
            credential: {
                id: credential.id,
                rawId: bufferToBase64url(credential.rawId),
                type: credential.type,
                response: {
                    authenticatorData: bufferToBase64url(assertion.authenticatorData),
                    clientDataJSON: bufferToBase64url(assertion.clientDataJSON),
                    signature: bufferToBase64url(assertion.signature),
                    userHandle: assertion.userHandle ? bufferToBase64url(assertion.userHandle) : null,
                },
            },
        }),
    });

    if (!finishRes.ok) {
        const body = await finishRes.json().catch(() => ({}));
        throw new Error(body.error || body.message || 'Passkey sign-in failed.');
    }

    const body = await finishRes.json().catch(() => ({}));
    return body.redirect || '/dashboard';
}

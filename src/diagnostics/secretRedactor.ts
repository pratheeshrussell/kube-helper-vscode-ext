export interface RedactionResult {
    text: string;
    count: number;
}

const REDACTED_MARKER = '[REDACTED]';

const SENSITIVE_KEY_NAME =
    /^(?:.*[_-])?(?:password|passwd|pwd|secret|token|api[-_]?key|access[-_]?key|secret[-_]?key|client[-_]?secret|private[-_]?key|auth(?:[-_]?token)?|credential|cookie|connection[-_]?string|database[-_]?url|db[-_]?url|dsn)$/i;

const PEM_BLOCK_RE =
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;

const AUTH_HEADER_RE =
    /\b(Authorization\s*:\s*)(Bearer|Basic|Token)\s+([^\s"'`,;]+)/gi;

const URL_CREDENTIALS_RE =
    /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@?#]+:)([^\s@/?#]+)(@)/gi;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

const AWS_KEY_RE = /\bAKIA[0-9A-Z]{16}\b/g;

const GITHUB_TOKEN_RE = /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g;

const COOKIE_HEADER_RE = /\b((?:Set-)?Cookie\s*:\s*)([^\r\n]+)/gi;

const KEY_VALUE_SECRET_RE =
    /(["']?\b[A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|secret[_-]?key|client[_-]?secret|private[_-]?key|credential|connection[_-]?string|database[_-]?url|db[_-]?url|dsn)\b["']?\s*[:=]\s*)(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"',;}\]]+))/gi;

const SAFE_PLACEHOLDERS = new Set([
    REDACTED_MARKER.toLowerCase(),
    'redacted',
    '<redacted>',
    '***',
    'null',
    'none',
    'true',
    'false',
    'undefined',
    '{}',
    '[]',
]);

function isSafePlaceholder(raw: string): boolean {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) {
        return true;
    }
    if (SAFE_PLACEHOLDERS.has(trimmed)) {
        return true;
    }
    if (/^\*+$/.test(trimmed)) {
        return true;
    }
    if (trimmed.startsWith('<set to ') || trimmed.startsWith('${')) {
        return true;
    }
    return false;
}

export function isSensitiveKeyName(name: string): boolean {
    return SENSITIVE_KEY_NAME.test(name.trim());
}

/**
 * Scrubs common secrets, tokens, credentials, and private keys from arbitrary
 * diagnostic text (logs, describe output, YAML snippets).
 */
export function redactText(input: string): RedactionResult {
    if (!input) {
        return { text: input, count: 0 };
    }

    let count = 0;
    let text = input;

    text = text.replace(PEM_BLOCK_RE, () => {
        count++;
        return `-----BEGIN PRIVATE KEY-----\n${REDACTED_MARKER}\n-----END PRIVATE KEY-----`;
    });

    text = text.replace(AUTH_HEADER_RE, (_match, prefix: string, scheme: string, value: string) => {
        if (isSafePlaceholder(value)) {
            return _match;
        }
        count++;
        return `${prefix}${scheme} ${REDACTED_MARKER}`;
    });

    text = text.replace(COOKIE_HEADER_RE, (_match, prefix: string, value: string) => {
        if (isSafePlaceholder(value)) {
            return _match;
        }
        count++;
        return `${prefix}${REDACTED_MARKER}`;
    });

    text = text.replace(URL_CREDENTIALS_RE, (_match, prefix: string, password: string, at: string) => {
        if (isSafePlaceholder(password)) {
            return _match;
        }
        count++;
        return `${prefix}${REDACTED_MARKER}${at}`;
    });

    text = text.replace(JWT_RE, () => {
        count++;
        return REDACTED_MARKER;
    });

    text = text.replace(AWS_KEY_RE, () => {
        count++;
        return REDACTED_MARKER;
    });

    text = text.replace(GITHUB_TOKEN_RE, () => {
        count++;
        return REDACTED_MARKER;
    });

    text = text.replace(
        KEY_VALUE_SECRET_RE,
        (match, prefix: string, doubleQuoted?: string, singleQuoted?: string, bare?: string) => {
            const rawVal = doubleQuoted ?? singleQuoted ?? bare ?? '';
            if (isSafePlaceholder(rawVal)) {
                return match;
            }
            // Avoid redacting quoted phrases such as key references in prose or YAML object keys
            if (bare && /^<.*>$/.test(bare)) {
                return match;
            }
            count++;
            if (doubleQuoted !== undefined) {
                return `${prefix}"${REDACTED_MARKER}"`;
            }
            if (singleQuoted !== undefined) {
                return `${prefix}'${REDACTED_MARKER}'`;
            }
            return `${prefix}${REDACTED_MARKER}`;
        }
    );

    return { text, count };
}

function sanitizeValue(value: unknown, parentKey: string, counter: { count: number }): unknown {
    if (value === null || value === undefined) {
        return value;
    }

    if (typeof value === 'string') {
        const res = redactText(value);
        counter.count += res.count;
        return res.text;
    }

    if (Array.isArray(value)) {
        // Redact literal container env values when the env var name looks sensitive
        if (parentKey === 'env') {
            return value.map((entry) => {
                if (
                    entry &&
                    typeof entry === 'object' &&
                    typeof (entry as Record<string, unknown>).name === 'string' &&
                    typeof (entry as Record<string, unknown>).value === 'string' &&
                    isSensitiveKeyName((entry as Record<string, unknown>).name as string)
                ) {
                    const envVal = (entry as Record<string, unknown>).value as string;
                    if (!isSafePlaceholder(envVal)) {
                        counter.count++;
                        return {
                            ...(entry as Record<string, unknown>),
                            value: REDACTED_MARKER,
                        };
                    }
                }
                return sanitizeValue(entry, '', counter);
            });
        }
        return value.map((item) => sanitizeValue(item, '', counter));
    }

    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        for (const [key, val] of Object.entries(obj)) {
            if (
                parentKey === 'metadata' &&
                (key === 'managedFields' || key === 'selfLink')
            ) {
                continue;
            }
            if (parentKey === 'annotations' && key === 'kubectl.kubernetes.io/last-applied-configuration') {
                continue;
            }
            out[key] = sanitizeValue(val, key, counter);
        }
        return out;
    }

    return value;
}

/**
 * Produces a redacted, noise-reduced copy of a Kubernetes resource object safe
 * to include in a diagnostic report or copy into an external chat window.
 */
export function sanitizeResourceForPrompt(resource: unknown): { resource: unknown; count: number } {
    if (!resource || typeof resource !== 'object') {
        return { resource, count: 0 };
    }

    const rawObj = resource as Record<string, unknown>;
    const isSecret = typeof rawObj.kind === 'string' && rawObj.kind.toLowerCase() === 'secret';
    const counter = { count: 0 };
    const sanitized = sanitizeValue(
        isSecret
            ? Object.fromEntries(
                  Object.entries(rawObj).filter(([key]) => key !== 'data' && key !== 'stringData')
              )
            : rawObj,
        '',
        counter
    ) as Record<string, unknown>;

    if (isSecret) {
        for (const field of ['data', 'stringData'] as const) {
            const section = rawObj[field];
            if (section && typeof section === 'object' && !Array.isArray(section)) {
                const redactedSection: Record<string, string> = {};
                for (const key of Object.keys(section as Record<string, unknown>)) {
                    redactedSection[key] = REDACTED_MARKER;
                    counter.count++;
                }
                sanitized[field] = redactedSection;
            }
        }
    }

    return { resource: sanitized, count: counter.count };
}

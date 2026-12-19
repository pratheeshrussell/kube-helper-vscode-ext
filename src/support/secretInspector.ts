import * as crypto from 'crypto';
import {
    DockerRegistryEntry,
    SecretCertificateGroup,
    SecretInspectionResult,
    TlsCertificateInfo,
    TlsCertificateStatus,
} from '../../common/rpcTypes';

const PEM_CERT_RE =
    /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const EXPIRING_SOON_DAYS = 30;

const EC_CURVE_BITS: Record<string, number> = {
    prime256v1: 256,
    secp256k1: 256,
    'P-256': 256,
    secp384r1: 384,
    'P-384': 384,
    secp521r1: 521,
    'P-521': 521,
};

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

export interface DecodedSecretValue {
    text: string;
    isBinary: boolean;
    byteLength: number;
}

/**
 * Decodes a base64 Kubernetes Secret value safely, detecting binary content
 * rather than silently producing garbled Latin-1 text.
 */
export function decodeSecretBase64(b64: string): DecodedSecretValue {
    const buf = Buffer.from(b64 || '', 'base64');
    try {
        const text = utf8FatalDecoder.decode(buf);
        // Treat NUL or unexpected control characters (excluding \t, \n, \r) as binary
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            if (code === 0 || (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d)) {
                return { text: '', isBinary: true, byteLength: buf.length };
            }
        }
        return { text, isBinary: false, byteLength: buf.length };
    } catch {
        return { text: '', isBinary: true, byteLength: buf.length };
    }
}

function getKeySizeBits(cert: crypto.X509Certificate): number | undefined {
    const key = cert.publicKey;
    const details = key.asymmetricKeyDetails;
    if (details?.modulusLength) {
        return details.modulusLength;
    }
    if (details?.namedCurve && EC_CURVE_BITS[details.namedCurve]) {
        return EC_CURVE_BITS[details.namedCurve];
    }
    if (key.asymmetricKeyType === 'ed25519') {
        return 256;
    }
    if (key.asymmetricKeyType === 'ed448') {
        return 448;
    }
    return undefined;
}

function formatSingleLineDn(dn: string): string {
    return dn.replace(/\r?\n/g, ', ').trim();
}

function parseSanList(rawSan: string | undefined): string[] {
    if (!rawSan) {
        return [];
    }
    return rawSan
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
}

/**
 * Parses one or more PEM-encoded X.509 certificates (e.g. a full TLS chain).
 */
export function parsePemCertificates(pem: string, now = new Date()): TlsCertificateInfo[] {
    const blocks = pem.match(PEM_CERT_RE);
    if (!blocks || blocks.length === 0) {
        return [];
    }

    const nowMs = now.getTime();
    return blocks.map((block, index) => {
        const cert = new crypto.X509Certificate(block);
        const validFromDate = new Date(cert.validFrom);
        const validToDate = new Date(cert.validTo);
        const daysUntilExpiry = Math.floor((validToDate.getTime() - nowMs) / MS_PER_DAY);

        let status: TlsCertificateStatus = 'valid';
        if (nowMs < validFromDate.getTime()) {
            status = 'not_yet_valid';
        } else if (nowMs > validToDate.getTime()) {
            status = 'expired';
        } else if (daysUntilExpiry <= EXPIRING_SOON_DAYS) {
            status = 'expiring_soon';
        }

        let isSelfSigned = false;
        if (cert.subject === cert.issuer) {
            try {
                isSelfSigned = cert.checkIssued(cert);
            } catch {
                isSelfSigned = false;
            }
        }

        return {
            index,
            subject: formatSingleLineDn(cert.subject),
            issuer: formatSingleLineDn(cert.issuer),
            subjectAltNames: parseSanList(cert.subjectAltName),
            validFrom: validFromDate.toISOString(),
            validTo: validToDate.toISOString(),
            daysUntilExpiry,
            status,
            serialNumber: cert.serialNumber,
            fingerprint256: cert.fingerprint256,
            keyType: cert.publicKey.asymmetricKeyType?.toUpperCase(),
            keySizeBits: getKeySizeBits(cert),
            isCa: cert.ca,
            isSelfSigned,
            keyUsage: cert.keyUsage && cert.keyUsage.length > 0 ? [...cert.keyUsage] : undefined,
        };
    });
}

/**
 * Parses `kubernetes.io/dockerconfigjson` or legacy `kubernetes.io/dockercfg`
 * JSON payloads into structured registry entries.
 */
export function parseDockerConfig(
    rawJson: string,
    isLegacyDockerCfg = false
): { entries: DockerRegistryEntry[]; error?: string } {
    try {
        const parsed = JSON.parse(rawJson);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return { entries: [], error: 'Docker config JSON must be an object.' };
        }

        const authsObj = isLegacyDockerCfg
            ? (parsed as Record<string, unknown>)
            : parsed.auths && typeof parsed.auths === 'object' && !Array.isArray(parsed.auths)
              ? (parsed.auths as Record<string, unknown>)
              : null;

        if (!authsObj) {
            return { entries: [], error: 'Missing "auths" object in .dockerconfigjson.' };
        }

        const entries: DockerRegistryEntry[] = Object.entries(authsObj)
            .map(([registry, rawEntry]) => {
                const entry =
                    rawEntry && typeof rawEntry === 'object'
                        ? (rawEntry as Record<string, unknown>)
                        : {};
                let username =
                    typeof entry.username === 'string' && entry.username.length > 0
                        ? entry.username
                        : undefined;
                let password =
                    typeof entry.password === 'string' && entry.password.length > 0
                        ? entry.password
                        : undefined;
                const email =
                    typeof entry.email === 'string' && entry.email.length > 0
                        ? entry.email
                        : undefined;
                const auth =
                    typeof entry.auth === 'string' && entry.auth.length > 0
                        ? entry.auth
                        : undefined;

                if (auth && (!username || !password)) {
                    const decoded = Buffer.from(auth, 'base64').toString('utf8');
                    const colonIdx = decoded.indexOf(':');
                    if (colonIdx !== -1) {
                        if (!username) {
                            username = decoded.slice(0, colonIdx) || undefined;
                        }
                        if (!password) {
                            password = decoded.slice(colonIdx + 1) || undefined;
                        }
                    }
                }

                return {
                    registry,
                    username,
                    email,
                    hasAuth: Boolean(auth || (username && password)),
                    hasPassword: Boolean(password),
                    password,
                };
            })
            .sort((a, b) => a.registry.localeCompare(b.registry));

        return { entries };
    } catch (err) {
        return {
            entries: [],
            error: `Invalid Docker config JSON: ${err instanceof Error ? err.message : String(err)}`,
        };
    }
}

function checkTlsKeyMatch(certPem: string, keyPem: string): { match?: boolean; error?: string } {
    try {
        const blocks = certPem.match(PEM_CERT_RE);
        if (!blocks || blocks.length === 0) {
            return {};
        }
        const leafCert = new crypto.X509Certificate(blocks[0]);
        const privateKey = crypto.createPrivateKey(keyPem);
        return { match: leafCert.checkPrivateKey(privateKey) };
    } catch (err) {
        return {
            error: `Could not verify tls.key against tls.crt: ${
                err instanceof Error ? err.message : String(err)
            }`,
        };
    }
}

/**
 * Inspects a Kubernetes Secret JSON object for X.509 TLS certificates,
 * tls.crt/tls.key pair matching, and Docker registry configs.
 */
export function inspectSecretObject(secret: any, now = new Date()): SecretInspectionResult {
    const secretType = typeof secret?.type === 'string' ? secret.type : 'Opaque';
    const data: Record<string, string> =
        secret?.data && typeof secret.data === 'object' ? secret.data : {};

    const certificates: SecretCertificateGroup[] = [];
    let dockerRegistries: DockerRegistryEntry[] = [];
    let dockerParseError: string | undefined;
    let tlsKeyMatch: boolean | undefined;
    let tlsKeyMatchError: string | undefined;

    for (const [key, b64] of Object.entries(data)) {
        if (typeof b64 !== 'string') {
            continue;
        }
        const decoded = decodeSecretBase64(b64);
        if (decoded.isBinary || !decoded.text) {
            continue;
        }

        if (decoded.text.includes('-----BEGIN CERTIFICATE-----')) {
            try {
                const certs = parsePemCertificates(decoded.text, now);
                if (certs.length > 0) {
                    certificates.push({ key, certs });
                }
            } catch (err) {
                certificates.push({
                    key,
                    certs: [],
                    error: `Failed to parse certificate in "${key}": ${
                        err instanceof Error ? err.message : String(err)
                    }`,
                });
            }
        }

        if (key === '.dockerconfigjson' || secretType === 'kubernetes.io/dockerconfigjson') {
            if (key === '.dockerconfigjson') {
                const parsed = parseDockerConfig(decoded.text, false);
                dockerRegistries = parsed.entries;
                dockerParseError = parsed.error;
            }
        } else if (key === '.dockercfg' || secretType === 'kubernetes.io/dockercfg') {
            if (key === '.dockercfg') {
                const parsed = parseDockerConfig(decoded.text, true);
                dockerRegistries = parsed.entries;
                dockerParseError = parsed.error;
            }
        }
    }

    if (typeof data['tls.crt'] === 'string' && typeof data['tls.key'] === 'string') {
        const certDecoded = decodeSecretBase64(data['tls.crt']);
        const keyDecoded = decodeSecretBase64(data['tls.key']);
        if (!certDecoded.isBinary && !keyDecoded.isBinary && certDecoded.text && keyDecoded.text) {
            const matchRes = checkTlsKeyMatch(certDecoded.text, keyDecoded.text);
            tlsKeyMatch = matchRes.match;
            tlsKeyMatchError = matchRes.error;
        }
    }

    return {
        secretType,
        certificates,
        dockerRegistries,
        dockerParseError,
        tlsKeyMatch,
        tlsKeyMatchError,
    };
}

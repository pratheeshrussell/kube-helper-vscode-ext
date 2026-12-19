import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
    decodeSecretBase64,
    inspectSecretObject,
    parseDockerConfig,
    parsePemCertificates,
} from '../../support/secretInspector';

function generateSelfSignedCert(cn: string, san: string): { certPem: string; keyPem: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kube-helper-cert-test-'));
    try {
        const keyPath = path.join(dir, 'tls.key');
        const certPath = path.join(dir, 'tls.crt');
        execFileSync(
            'openssl',
            [
                'req',
                '-x509',
                '-newkey',
                'ec',
                '-pkeyopt',
                'ec_paramgen_curve:prime256v1',
                '-nodes',
                '-keyout',
                keyPath,
                '-out',
                certPath,
                '-days',
                '10',
                '-subj',
                `/CN=${cn}`,
                '-addext',
                `subjectAltName=${san}`,
            ],
            { stdio: 'pipe' }
        );
        return {
            certPem: fs.readFileSync(certPath, 'utf8'),
            keyPem: fs.readFileSync(keyPath, 'utf8'),
        };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('secretInspector', () => {
    it('decodes UTF-8 secrets cleanly and flags binary payloads', () => {
        const utf8 = decodeSecretBase64(Buffer.from('héllo 🚀 world', 'utf8').toString('base64'));
        assert.equal(utf8.isBinary, false);
        assert.equal(utf8.text, 'héllo 🚀 world');

        const binary = decodeSecretBase64(Buffer.from([0x00, 0xff, 0xfe, 0x80]).toString('base64'));
        assert.equal(binary.isBinary, true);
        assert.equal(binary.byteLength, 4);
    });

    it('parses modern .dockerconfigjson and legacy .dockercfg registries', () => {
        const authEncoded = Buffer.from('robot:s3cr3t', 'utf8').toString('base64');
        const modern = parseDockerConfig(
            JSON.stringify({
                auths: {
                    'ghcr.io': { auth: authEncoded, email: 'ci@example.com' },
                    'docker.io': { username: 'alice', password: 'pw' },
                },
            }),
            false
        );
        assert.equal(modern.error, undefined);
        assert.equal(modern.entries.length, 2);
        assert.equal(modern.entries[0].registry, 'docker.io');
        assert.equal(modern.entries[0].username, 'alice');
        assert.equal(modern.entries[0].password, 'pw');
        assert.equal(modern.entries[1].registry, 'ghcr.io');
        assert.equal(modern.entries[1].username, 'robot');
        assert.equal(modern.entries[1].password, 's3cr3t');
        assert.equal(modern.entries[1].email, 'ci@example.com');
        assert.equal(modern.entries[1].hasAuth, true);

        const legacy = parseDockerConfig(
            JSON.stringify({ 'registry.internal': { auth: authEncoded } }),
            true
        );
        assert.equal(legacy.entries.length, 1);
        assert.equal(legacy.entries[0].username, 'robot');

        const invalid = parseDockerConfig('{not json', false);
        assert.ok(invalid.error);
    });

    it('parses X.509 certificate metadata, expiry statuses, and tls.key match/mismatch', () => {
        const pairA = generateSelfSignedCert('api.example.com', 'DNS:api.example.com,DNS:*.example.com');
        const pairB = generateSelfSignedCert('other.example.com', 'DNS:other.example.com');

        const certsNow = parsePemCertificates(pairA.certPem);
        assert.equal(certsNow.length, 1);
        assert.equal(certsNow[0].status, 'expiring_soon');
        assert.equal(certsNow[0].isSelfSigned, true);
        assert.equal(certsNow[0].keyType, 'EC');
        assert.equal(certsNow[0].keySizeBits, 256);
        assert.ok(certsNow[0].subject.includes('api.example.com'));
        assert.ok(certsNow[0].subjectAltNames.includes('DNS:api.example.com'));
        assert.ok(certsNow[0].subjectAltNames.includes('DNS:*.example.com'));

        const future = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
        const expired = parsePemCertificates(pairA.certPem, future);
        assert.equal(expired[0].status, 'expired');

        const past = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
        const notYetValid = parsePemCertificates(pairA.certPem, past);
        assert.equal(notYetValid[0].status, 'not_yet_valid');

        const matchingSecret = inspectSecretObject({
            type: 'kubernetes.io/tls',
            data: {
                'tls.crt': Buffer.from(pairA.certPem).toString('base64'),
                'tls.key': Buffer.from(pairA.keyPem).toString('base64'),
            },
        });
        assert.equal(matchingSecret.tlsKeyMatch, true);
        assert.equal(matchingSecret.certificates.length, 1);

        const mismatchedSecret = inspectSecretObject({
            type: 'kubernetes.io/tls',
            data: {
                'tls.crt': Buffer.from(pairA.certPem).toString('base64'),
                'tls.key': Buffer.from(pairB.keyPem).toString('base64'),
            },
        });
        assert.equal(mismatchedSecret.tlsKeyMatch, false);
    });
});

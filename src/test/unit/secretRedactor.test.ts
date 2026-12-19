import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
    isSensitiveKeyName,
    redactText,
    sanitizeResourceForPrompt,
} from '../../diagnostics/secretRedactor';

describe('secretRedactor', () => {
    it('identifies sensitive key names accurately', () => {
        assert.equal(isSensitiveKeyName('DB_PASSWORD'), true);
        assert.equal(isSensitiveKeyName('api_key'), true);
        assert.equal(isSensitiveKeyName('CLIENT_SECRET'), true);
        assert.equal(isSensitiveKeyName('DATABASE_URL'), true);
        assert.equal(isSensitiveKeyName('LOG_LEVEL'), false);
        assert.equal(isSensitiveKeyName('PORT'), false);
    });

    it('redacts bearer tokens, cookies, URL credentials, JWTs, AWS/GitHub keys, and PEM blocks', () => {
        const fakeJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6y';
        const fakeAws = 'AKIAIOSFODNN7EXAMPLE';
        const fakeGh = 'ghp_1234567890abcdefghij1234567890';
        const raw = [
            'Authorization: Bearer super-secret-token',
            'Set-Cookie: session=abc123; HttpOnly',
            'postgres://admin:s3cr3tpass@db.internal:5432/app',
            `jwt=${fakeJwt}`,
            `key=${fakeAws}`,
            `token=${fakeGh}`,
            '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
        ].join('\n');

        const { text, count } = redactText(raw);

        assert.ok(count >= 7, `expected at least 7 redactions, got ${count}`);
        assert.ok(!text.includes('super-secret-token'));
        assert.ok(!text.includes('session=abc123'));
        assert.ok(!text.includes('s3cr3tpass'));
        assert.ok(!text.includes(fakeJwt));
        assert.ok(!text.includes(fakeAws));
        assert.ok(!text.includes(fakeGh));
        assert.ok(!text.includes('MIIEowIBAAKCAQEA'));
        assert.ok(text.includes('postgres://admin:[REDACTED]@db.internal:5432/app'));
    });

    it('preserves Kubernetes prose that mentions secret without an assigned value', () => {
        const raw = 'Error: secret "db-creds" not found in namespace "prod"';
        const { text, count } = redactText(raw);
        assert.equal(count, 0);
        assert.equal(text, raw);
    });

    it('redacts Secret manifests, sensitive env vars, and strips noisy metadata fields', () => {
        const secret = {
            kind: 'Secret',
            metadata: {
                name: 'db-creds',
                managedFields: [{ manager: 'kubectl' }],
                annotations: {
                    'kubectl.kubernetes.io/last-applied-configuration': '{"data":{"password":"abc"}}',
                    'app.kubernetes.io/part-of': 'billing',
                },
            },
            data: {
                password: 'cGFzc3dvcmQ=',
                username: 'YWRtaW4=',
            },
            stringData: {
                apiKey: 'plain-api-key',
            },
        };

        const res = sanitizeResourceForPrompt(secret);
        const sanitized = res.resource as any;

        assert.equal(res.count, 3);
        assert.equal(sanitized.metadata.managedFields, undefined);
        assert.equal(
            sanitized.metadata.annotations['kubectl.kubernetes.io/last-applied-configuration'],
            undefined
        );
        assert.equal(sanitized.metadata.annotations['app.kubernetes.io/part-of'], 'billing');
        assert.equal(sanitized.data.password, '[REDACTED]');
        assert.equal(sanitized.data.username, '[REDACTED]');
        assert.equal(sanitized.stringData.apiKey, '[REDACTED]');
    });

    it('redacts sensitive literal container env values while keeping valueFrom references intact', () => {
        const pod = {
            kind: 'Pod',
            spec: {
                containers: [
                    {
                        name: 'api',
                        env: [
                            { name: 'DB_PASSWORD', value: 'hunter2' },
                            { name: 'APP_ENV', value: 'production' },
                            {
                                name: 'API_TOKEN',
                                valueFrom: { secretKeyRef: { name: 'api-secret', key: 'token' } },
                            },
                        ],
                    },
                ],
            },
        };

        const { resource, count } = sanitizeResourceForPrompt(pod);
        const env = (resource as any).spec.containers[0].env;
        assert.equal(count, 1);
        assert.equal(env[0].value, '[REDACTED]');
        assert.equal(env[1].value, 'production');
        assert.deepEqual(env[2].valueFrom, { secretKeyRef: { name: 'api-secret', key: 'token' } });
    });
});

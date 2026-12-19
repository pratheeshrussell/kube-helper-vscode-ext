import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
    collectReferencedEnvSources,
    resolvePodEnvEntries,
} from '../../support/envResolver';

describe('envResolver', () => {
    it('collects unique referenced ConfigMap and Secret names across container groups', () => {
        const pod = {
            spec: {
                initContainers: [
                    {
                        name: 'init',
                        envFrom: [{ configMapRef: { name: 'cfg-a' } }],
                    },
                ],
                containers: [
                    {
                        name: 'app',
                        envFrom: [
                            { configMapRef: { name: 'cfg-a' } },
                            { secretRef: { name: 'sec-missing' } },
                        ],
                        env: [
                            { name: 'X', valueFrom: { configMapKeyRef: { name: 'cfg-b', key: 'k' } } },
                            { name: 'Y', valueFrom: { secretKeyRef: { name: 'sec-a', key: 'pw' } } },
                        ],
                    },
                ],
            },
        };

        const refs = collectReferencedEnvSources(pod);
        assert.deepEqual(refs.configMaps.sort(), ['cfg-a', 'cfg-b']);
        assert.deepEqual(refs.secrets.sort(), ['sec-a', 'sec-missing']);
    });

    it('resolves literals, ConfigMaps, Secrets, missing refs/keys, optional refs, and runtime fields', () => {
        const pod = {
            spec: {
                initContainers: [
                    {
                        name: 'init-db',
                        env: [{ name: 'INIT_FLAG', value: 'true' }],
                    },
                ],
                containers: [
                    {
                        name: 'app',
                        envFrom: [
                            { prefix: 'CFG_', configMapRef: { name: 'app-cfg' } },
                            { secretRef: { name: 'missing-sec' } },
                            { secretRef: { name: 'opt-sec', optional: true } },
                        ],
                        env: [
                            { name: 'DB_PASSWORD', value: 'literal-secret' },
                            { name: 'MODE', value: 'prod' },
                            {
                                name: 'PORT',
                                valueFrom: { configMapKeyRef: { name: 'app-cfg', key: 'port' } },
                            },
                            {
                                name: 'NO_SUCH_KEY',
                                valueFrom: { configMapKeyRef: { name: 'app-cfg', key: 'absent' } },
                            },
                            {
                                name: 'API_KEY',
                                valueFrom: { secretKeyRef: { name: 'api-sec', key: 'key' } },
                            },
                            {
                                name: 'FORBIDDEN_KEY',
                                valueFrom: { secretKeyRef: { name: 'locked-sec', key: 'val' } },
                            },
                            {
                                name: 'POD_IP',
                                valueFrom: { fieldRef: { fieldPath: 'status.podIP' } },
                            },
                            {
                                name: 'MEM_LIMIT',
                                valueFrom: { resourceFieldRef: { resource: 'limits.memory' } },
                            },
                        ],
                    },
                ],
            },
        };

        const configMaps = new Map<string, any>([
            ['app-cfg', { data: { port: '8080', region: 'us-east-1' } }],
        ]);
        const secrets = new Map<string, any>([
            ['api-sec', { data: { key: Buffer.from('tok-123', 'utf8').toString('base64') } }],
        ]);
        const errors = {
            configMaps: new Map<string, string>(),
            secrets: new Map<string, string>([
                ['missing-sec', 'Error from server (NotFound): secrets "missing-sec" not found'],
                ['opt-sec', 'Error from server (NotFound): secrets "opt-sec" not found'],
                ['locked-sec', 'Error from server (Forbidden): secrets "locked-sec" is forbidden'],
            ]),
        };

        const entries = resolvePodEnvEntries(pod, configMaps, secrets, errors);
        const byName = new Map(entries.map((e) => [e.name, e]));

        assert.equal(byName.get('INIT_FLAG')?.containerType, 'init');
        assert.equal(byName.get('CFG_port')?.value, '8080');
        assert.equal(byName.get('CFG_region')?.value, 'us-east-1');
        assert.equal(byName.get('DB_PASSWORD')?.isSensitive, true);
        assert.equal(byName.get('MODE')?.isSensitive, false);
        assert.equal(byName.get('PORT')?.status, 'resolved');
        assert.equal(byName.get('PORT')?.value, '8080');
        assert.equal(byName.get('NO_SUCH_KEY')?.status, 'missing_key');
        assert.equal(byName.get('API_KEY')?.status, 'resolved');
        assert.equal(byName.get('API_KEY')?.isSensitive, true);
        assert.equal(byName.get('API_KEY')?.value, 'tok-123');
        assert.equal(byName.get('FORBIDDEN_KEY')?.status, 'error');
        assert.equal(byName.get('POD_IP')?.status, 'dynamic');
        assert.equal(byName.get('MEM_LIMIT')?.status, 'dynamic');

        const missingRef = entries.find((e) => e.sourceRef === 'Secret/missing-sec');
        assert.equal(missingRef?.status, 'missing_resource');

        const optRef = entries.find((e) => e.sourceRef === 'Secret/opt-sec');
        assert.equal(optRef?.status, 'optional_missing');
    });
});

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { emptyClusterStats, parseClusterStats } from '../../k8s/statsParser';

describe('statsParser', () => {
    it('returns zeroed cluster stats from emptyClusterStats()', () => {
        assert.deepEqual(emptyClusterStats(), {
            pods: { total: 0, running: 0, failed: 0, pending: 0, data: { failed: [] } },
            nodes: { total: 0, ready: 0, notReady: 0 },
            deployments: { total: 0, ready: 0, failed: 0 },
            services: { total: 0 },
        });
    });

    it('aggregates pods, nodes, deployments, and services accurately', () => {
        const items = [
            { kind: 'Pod', metadata: { name: 'p-run', namespace: 'default' }, status: { phase: 'Running' } },
            { kind: 'Pod', metadata: { name: 'p-done', namespace: 'default' }, status: { phase: 'Succeeded' } },
            { kind: 'Pod', metadata: { name: 'p-pend', namespace: 'default' }, status: { phase: 'Pending' } },
            {
                kind: 'Pod',
                metadata: { name: 'p-fail', namespace: 'prod' },
                status: { phase: 'Failed', reason: 'Evicted', message: 'OOM' },
            },
            {
                kind: 'Node',
                metadata: { name: 'n1' },
                status: { conditions: [{ type: 'Ready', status: 'True' }] },
            },
            {
                kind: 'Node',
                metadata: { name: 'n2' },
                status: { conditions: [{ type: 'Ready', status: 'False' }] },
            },
            {
                kind: 'Deployment',
                metadata: { name: 'd-ok' },
                spec: { replicas: 2 },
                status: { readyReplicas: 2 },
            },
            {
                kind: 'Deployment',
                metadata: { name: 'd-bad' },
                spec: { replicas: 3 },
                status: { readyReplicas: 1 },
            },
            {
                kind: 'Deployment',
                metadata: { name: 'd-zero' },
                spec: { replicas: 0 },
                status: { readyReplicas: 0 },
            },
            { kind: 'Service', metadata: { name: 'svc-1' } },
            { kind: 'Service', metadata: { name: 'svc-2' } },
            { kind: 'ConfigMap', metadata: { name: 'ignored' } },
        ];

        const stats = parseClusterStats(items);

        assert.deepEqual(stats.pods, {
            total: 4,
            running: 2,
            failed: 1,
            pending: 1,
            data: {
                failed: [
                    {
                        name: 'p-fail',
                        namespace: 'prod',
                        reason: 'Evicted',
                        message: 'OOM',
                    },
                ],
            },
        });
        assert.deepEqual(stats.nodes, { total: 2, ready: 1, notReady: 1 });
        assert.deepEqual(stats.deployments, { total: 3, ready: 1, failed: 2 });
        assert.deepEqual(stats.services, { total: 2 });
    });
});

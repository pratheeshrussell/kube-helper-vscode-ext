import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { emptyClusterStats, parseClusterStats } from '../../k8s/statsParser';

describe('statsParser', () => {
    it('returns zeroed cluster stats from emptyClusterStats()', () => {
        assert.deepEqual(emptyClusterStats(), {
            pods: { total: 0, running: 0, failed: 0, pending: 0, data: { failed: [], pending: [] } },
            nodes: { total: 0, ready: 0, notReady: 0 },
            deployments: { total: 0, ready: 0, failed: 0 },
            services: { total: 0 },
            issues: [],
        });
    });

    it('aggregates pods, nodes, deployments, and services accurately including container states', () => {
        const items = [
            {
                kind: 'Pod',
                metadata: { name: 'p-run', namespace: 'default' },
                status: {
                    phase: 'Running',
                    containerStatuses: [{ name: 'app', ready: true, restartCount: 0 }],
                },
            },
            { kind: 'Pod', metadata: { name: 'p-done', namespace: 'default' }, status: { phase: 'Succeeded' } },
            { kind: 'Pod', metadata: { name: 'p-pend', namespace: 'default' }, status: { phase: 'Pending' } },
            {
                kind: 'Pod',
                metadata: { name: 'p-notready', namespace: 'default' },
                status: {
                    phase: 'Running',
                    containerStatuses: [{ name: 'app', ready: false, restartCount: 0 }],
                },
            },
            {
                kind: 'Pod',
                metadata: { name: 'p-crash', namespace: 'kube-helper-test' },
                status: {
                    phase: 'Running',
                    containerStatuses: [
                        {
                            name: 'app',
                            ready: false,
                            restartCount: 5,
                            state: { waiting: { reason: 'CrashLoopBackOff', message: 'back-off restarting' } },
                        },
                    ],
                },
            },
            {
                kind: 'Pod',
                metadata: { name: 'p-oom', namespace: 'kube-helper-test' },
                status: {
                    phase: 'Running',
                    containerStatuses: [
                        {
                            name: 'app',
                            ready: false,
                            restartCount: 2,
                            lastState: { terminated: { reason: 'OOMKilled', exitCode: 137 } },
                        },
                    ],
                },
            },
            {
                kind: 'Pod',
                metadata: { name: 'p-img', namespace: 'kube-helper-test' },
                status: {
                    phase: 'Pending',
                    containerStatuses: [
                        {
                            name: 'app',
                            ready: false,
                            state: { waiting: { reason: 'ImagePullBackOff', message: 'not found' } },
                        },
                    ],
                },
            },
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
                status: { conditions: [{ type: 'Ready', status: 'False', reason: 'KubeletNotReady', message: 'down' }] },
            },
            {
                kind: 'Deployment',
                metadata: { name: 'd-ok', namespace: 'default' },
                spec: { replicas: 2 },
                status: { readyReplicas: 2 },
            },
            {
                kind: 'Deployment',
                metadata: { name: 'd-bad', namespace: 'default' },
                spec: { replicas: 3 },
                status: { readyReplicas: 1 },
            },
            {
                kind: 'Deployment',
                metadata: { name: 'd-zero', namespace: 'default' },
                spec: { replicas: 0 },
                status: { readyReplicas: 0 },
            },
            { kind: 'Service', metadata: { name: 'svc-1' } },
            { kind: 'Service', metadata: { name: 'svc-2' } },
            { kind: 'ConfigMap', metadata: { name: 'ignored' } },
        ];

        const stats = parseClusterStats(items);

        assert.equal(stats.pods.total, 8);
        assert.equal(stats.pods.running, 2);
        assert.equal(stats.pods.pending, 2);
        assert.equal(stats.pods.failed, 4);
        assert.equal(stats.pods.data.failed?.length, 4);
        assert.equal(stats.pods.data.pending?.length, 2);
        assert.deepEqual(stats.nodes, { total: 2, ready: 1, notReady: 1 });
        // Scaled-to-zero Deployment is no longer counted as failed
        assert.deepEqual(stats.deployments, { total: 3, ready: 2, failed: 1 });
        assert.deepEqual(stats.services, { total: 2 });

        // Issues sorted: critical Node first, then critical Pods (by restarts desc), then warnings
        assert.equal(stats.issues[0].kind, 'Node');
        assert.equal(stats.issues[0].name, 'n2');
        assert.equal(stats.issues[0].severity, 'critical');
        assert.equal(stats.issues[1].name, 'p-crash');
        assert.equal(stats.issues[1].restarts, 5);
        assert.ok(stats.issues.some((i) => i.name === 'p-oom' && i.reason === 'OOMKilled'));
        assert.ok(stats.issues.some((i) => i.name === 'p-img' && i.reason === 'ImagePullBackOff'));
        assert.ok(stats.issues.some((i) => i.name === 'p-notready' && i.severity === 'warning'));
        assert.ok(stats.issues.some((i) => i.name === 'd-bad' && i.severity === 'warning'));
        assert.ok(!stats.issues.some((i) => i.name === 'd-zero'));
    });

    it('detects StatefulSet, DaemonSet, Job, PVC, and Node pressure issues', () => {
        const stats = parseClusterStats([
            {
                kind: 'Node',
                metadata: { name: 'n-disk' },
                status: {
                    conditions: [
                        { type: 'Ready', status: 'True' },
                        { type: 'DiskPressure', status: 'True', message: 'disk almost full' },
                    ],
                },
            },
            {
                kind: 'StatefulSet',
                metadata: { name: 'db', namespace: 'data' },
                spec: { replicas: 2 },
                status: { readyReplicas: 0 },
            },
            {
                kind: 'DaemonSet',
                metadata: { name: 'agent', namespace: 'kube-system' },
                status: { desiredNumberScheduled: 3, numberReady: 2 },
            },
            {
                kind: 'Job',
                metadata: { name: 'migrate', namespace: 'prod' },
                status: {
                    failed: 2,
                    conditions: [{ type: 'Failed', status: 'True', reason: 'BackoffLimitExceeded', message: 'limit reached' }],
                },
            },
            {
                kind: 'PersistentVolumeClaim',
                metadata: { name: 'uploads', namespace: 'prod' },
                spec: { storageClassName: 'gp3' },
                status: { phase: 'Pending' },
            },
            {
                kind: 'Pod',
                metadata: { name: 'init-stuck', namespace: 'prod' },
                status: {
                    phase: 'Pending',
                    initContainerStatuses: [
                        { name: 'init-db', state: { terminated: { reason: 'Error', exitCode: 1 } } },
                    ],
                },
            },
        ]);

        const ids = stats.issues.map((i) => i.id);
        assert.ok(ids.includes('Node/_/n-disk:DiskPressure'));
        assert.ok(ids.includes('StatefulSet/data/db'));
        assert.ok(ids.includes('DaemonSet/kube-system/agent'));
        assert.ok(ids.includes('Job/prod/migrate'));
        assert.ok(ids.includes('PersistentVolumeClaim/prod/uploads'));
        assert.ok(ids.includes('Pod/prod/init-stuck'));
        assert.equal(stats.issues.find((i) => i.name === 'db')?.severity, 'critical');
        assert.equal(stats.issues.find((i) => i.name === 'agent')?.severity, 'warning');
        assert.equal(stats.issues.find((i) => i.name === 'uploads')?.severity, 'warning');
    });
});

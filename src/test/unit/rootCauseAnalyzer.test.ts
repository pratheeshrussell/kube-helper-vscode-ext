import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { analyzeResource } from '../../diagnostics/rootCauseAnalyzer';

describe('rootCauseAnalyzer', () => {
    it('detects OOMKilled + CrashLoopBackOff on a Pod and redacts secrets in chatPrompt', () => {
        const { report, markdown } = analyzeResource({
            resourceType: 'pod',
            displayKind: 'Pod',
            name: 'api-7d4b',
            namespace: 'prod',
            context: 'prod-cluster',
            resource: {
                kind: 'Pod',
                spec: {
                    containers: [
                        {
                            name: 'api',
                            resources: { limits: { memory: '256Mi' } },
                            env: [{ name: 'DB_PASSWORD', value: 'top-secret-pw' }],
                        },
                    ],
                },
                status: {
                    phase: 'Running',
                    containerStatuses: [
                        {
                            name: 'api',
                            ready: false,
                            restartCount: 6,
                            state: { waiting: { reason: 'CrashLoopBackOff', message: 'back-off 5m0s restarting failed container' } },
                            lastState: { terminated: { reason: 'OOMKilled', exitCode: 137 } },
                        },
                    ],
                },
            },
            events: [
                { type: 'Warning', reason: 'BackOff', message: 'Back-off restarting failed container', count: 6 },
            ],
            previousLogs: 'INFO starting\nERROR Authorization: Bearer my-live-jwt-token\nFATAL out of memory\n',
        });

        assert.equal(report.overallSeverity, 'critical');
        const codes = report.findings.map((f) => f.code);
        assert.ok(codes.includes('OOM_KILLED'));
        assert.ok(codes.includes('CRASH_LOOP_BACKOFF'));
        assert.ok(!codes.includes('WARNING_EVENTS'), 'BackOff event should not duplicate as generic warning');
        assert.ok(report.redactionCount >= 2);
        assert.ok(!report.chatPrompt.includes('top-secret-pw'));
        assert.ok(!report.chatPrompt.includes('my-live-jwt-token'));
        assert.ok(!markdown.includes('my-live-jwt-token'));
        assert.ok(!markdown.includes('Chat Handover Prompt'));
        assert.ok(report.chatPrompt.includes('256Mi'));
    });

    it('classifies ImagePullBackOff authentication errors', () => {
        const { report } = analyzeResource({
            resourceType: 'pod',
            displayKind: 'Pod',
            name: 'web-1',
            namespace: 'default',
            resource: {
                kind: 'Pod',
                spec: { containers: [{ name: 'web', image: 'ghcr.io/org/private:v1', resources: { limits: { memory: '128Mi' } }, readinessProbe: {} }] },
                status: {
                    phase: 'Pending',
                    containerStatuses: [{ name: 'web', ready: false, state: { waiting: { reason: 'ImagePullBackOff' } } }],
                },
            },
            events: [
                { type: 'Warning', reason: 'Failed', message: 'Failed to pull image "ghcr.io/org/private:v1": unauthorized: authentication required' },
            ],
        });

        const imgFinding = report.findings.find((f) => f.code === 'IMAGE_PULL_BACKOFF');
        assert.ok(imgFinding);
        assert.match(imgFinding.suggestions[0], /authentication|imagePullSecrets/i);
    });

    it('detects CreateContainerConfigError and FailedScheduling on a Pod', () => {
        const { report } = analyzeResource({
            resourceType: 'pod',
            displayKind: 'Pod',
            name: 'worker-1',
            namespace: 'staging',
            resource: {
                kind: 'Pod',
                spec: { containers: [{ name: 'worker' }] },
                status: {
                    phase: 'Pending',
                    conditions: [{ type: 'PodScheduled', status: 'False', reason: 'Unschedulable', message: '0/3 nodes are available: 3 Insufficient memory.' }],
                    containerStatuses: [{ name: 'worker', ready: false, state: { waiting: { reason: 'CreateContainerConfigError', message: 'secret "db-creds" not found' } } }],
                },
            },
        });

        const codes = report.findings.map((f) => f.code);
        assert.ok(codes.includes('CONFIG_ERROR'));
        assert.ok(codes.includes('FAILED_SCHEDULING'));
        const sched = report.findings.find((f) => f.code === 'FAILED_SCHEDULING');
        assert.ok(sched?.suggestions.some((s) => /requests|nodes/i.test(s)));
    });

    it('detects blocked init containers and probe failures', () => {
        const { report } = analyzeResource({
            resourceType: 'pod',
            displayKind: 'Pod',
            name: 'app-1',
            namespace: 'default',
            resource: {
                kind: 'Pod',
                spec: { containers: [{ name: 'app' }] },
                status: {
                    phase: 'Pending',
                    initContainerStatuses: [
                        { name: 'migrate', state: { terminated: { reason: 'Error', exitCode: 1, message: 'connection refused' } } },
                    ],
                },
            },
            events: [{ type: 'Warning', reason: 'Unhealthy', message: 'Readiness probe failed: HTTP probe failed with statuscode: 503' }],
        });

        const codes = report.findings.map((f) => f.code);
        assert.ok(codes.includes('INIT_CONTAINER_BLOCKED'));
        assert.ok(codes.includes('PROBE_FAILED'));
    });

    it('treats scaled-to-zero Deployments as info instead of critical', () => {
        const { report } = analyzeResource({
            resourceType: 'deployment',
            displayKind: 'Deployment',
            name: 'batch',
            namespace: 'default',
            resource: { kind: 'Deployment', spec: { replicas: 0 }, status: { readyReplicas: 0 } },
        });

        assert.equal(report.overallSeverity, 'info');
        assert.equal(report.findings[0].code, 'SCALED_TO_ZERO');
    });

    it('detects Deployment ProgressDeadlineExceeded', () => {
        const { report } = analyzeResource({
            resourceType: 'deployment',
            displayKind: 'Deployment',
            name: 'payments',
            namespace: 'prod',
            resource: {
                kind: 'Deployment',
                spec: { replicas: 3 },
                status: {
                    readyReplicas: 1,
                    unavailableReplicas: 2,
                    conditions: [
                        { type: 'Progressing', status: 'False', reason: 'ProgressDeadlineExceeded', message: 'ReplicaSet timed out progressing.' },
                    ],
                },
            },
        });

        assert.equal(report.overallSeverity, 'critical');
        assert.ok(report.findings.some((f) => f.code === 'DEPLOYMENT_PROGRESS_DEADLINE'));
        assert.ok(report.findings.some((f) => f.code === 'WORKLOAD_REPLICAS_UNAVAILABLE'));
    });

    it('detects Service selector mismatch and targetPort mismatch', () => {
        const mismatch = analyzeResource({
            resourceType: 'service',
            displayKind: 'Service',
            name: 'api-svc',
            namespace: 'default',
            resource: {
                kind: 'Service',
                spec: { selector: { app: 'api' }, ports: [{ port: 80, targetPort: 8080 }] },
            },
            related: { endpoints: { subsets: [] }, matchingPods: [] },
        });
        assert.equal(mismatch.report.overallSeverity, 'critical');
        assert.match(mismatch.report.findings[0].title, /matches 0 pods/i);

        const portMismatch = analyzeResource({
            resourceType: 'service',
            displayKind: 'Service',
            name: 'api-svc',
            namespace: 'default',
            resource: {
                kind: 'Service',
                spec: { selector: { app: 'api' }, ports: [{ port: 80, targetPort: 9090 }] },
            },
            related: {
                endpoints: { subsets: [{ addresses: [{ ip: '10.0.0.1' }] }] },
                matchingPods: [{ metadata: { name: 'api-1' }, status: { phase: 'Running' }, spec: { containers: [{ ports: [{ containerPort: 8080 }] }] } }],
            },
        });
        assert.equal(portMismatch.report.overallSeverity, 'warning');
        assert.equal(portMismatch.report.findings[0].code, 'SERVICE_PORT_MISMATCH');
    });

    it('detects PVC Pending, Job failure, and Node NotReady/pressure', () => {
        const pvc = analyzeResource({
            resourceType: 'pvc',
            displayKind: 'PersistentVolumeClaim',
            name: 'data',
            namespace: 'default',
            resource: { kind: 'PersistentVolumeClaim', spec: { storageClassName: 'fast' }, status: { phase: 'Pending' } },
        });
        assert.equal(pvc.report.findings[0].code, 'PVC_PENDING');

        const job = analyzeResource({
            resourceType: 'job',
            displayKind: 'Job',
            name: 'nightly',
            namespace: 'default',
            resource: {
                kind: 'Job',
                status: { failed: 3, conditions: [{ type: 'Failed', status: 'True', reason: 'BackoffLimitExceeded', message: 'Job has reached the specified backoff limit' }] },
            },
        });
        assert.equal(job.report.findings[0].code, 'JOB_BACKOFF_EXCEEDED');

        const node = analyzeResource({
            resourceType: 'node',
            displayKind: 'Node',
            name: 'worker-a',
            resource: {
                kind: 'Node',
                status: {
                    conditions: [
                        { type: 'Ready', status: 'False', reason: 'KubeletNotReady', message: 'runtime network not ready' },
                        { type: 'DiskPressure', status: 'True', reason: 'KubeletHasDiskPressure', message: 'disk full' },
                    ],
                },
            },
        });
        assert.deepEqual(
            node.report.findings.map((f) => f.code),
            ['NODE_NOT_READY', 'NODE_PRESSURE']
        );
    });

    it('returns HEALTHY when no issues or warnings are found', () => {
        const { report } = analyzeResource({
            resourceType: 'pod',
            displayKind: 'Pod',
            name: 'ok-pod',
            namespace: 'default',
            resource: {
                kind: 'Pod',
                spec: {
                    containers: [
                        {
                            name: 'app',
                            resources: { limits: { memory: '128Mi' } },
                            readinessProbe: { httpGet: { path: '/health', port: 8080 } },
                        },
                    ],
                },
                status: {
                    phase: 'Running',
                    containerStatuses: [{ name: 'app', ready: true, restartCount: 0 }],
                },
            },
        });

        assert.equal(report.overallSeverity, 'healthy');
        assert.equal(report.findings[0].code, 'HEALTHY');
    });
});

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
    computeBlastRadius,
    detectBrokenLinks,
    type AnalysisEdge,
    type AnalysisNode,
} from '../../../common/graphAnalysis';

describe('graphAnalysis', () => {
    it('computes Secret blast radius without bleeding sideways through a shared default ServiceAccount', () => {
        const nodes: AnalysisNode[] = [
            { id: 'Ingress/web-ing', resourceType: 'Ingress', name: 'web-ing' },
            { id: 'Service/api-svc', resourceType: 'Service', name: 'api-svc' },
            { id: 'Deployment/api', resourceType: 'Deployment', name: 'api' },
            { id: 'ReplicaSet/api-rs', resourceType: 'ReplicaSet', name: 'api-rs' },
            { id: 'PodGroup/ReplicaSet/api-rs', resourceType: 'PodGroup', name: 'api-rs Pods' },
            { id: 'Secret/db-creds', resourceType: 'Secret', name: 'db-creds' },
            { id: 'ServiceAccount/default', resourceType: 'ServiceAccount', name: 'default' },
            { id: 'Deployment/unrelated', resourceType: 'Deployment', name: 'unrelated' },
            { id: 'Pod/unrelated-1', resourceType: 'Pod', name: 'unrelated-1' },
        ];

        const edges: AnalysisEdge[] = [
            { id: 'e1', source: 'Ingress/web-ing', target: 'Service/api-svc', relation: 'routes' },
            { id: 'e2', source: 'Service/api-svc', target: 'PodGroup/ReplicaSet/api-rs', relation: 'routes' },
            { id: 'e3', source: 'Deployment/api', target: 'ReplicaSet/api-rs', relation: 'owns' },
            { id: 'e4', source: 'ReplicaSet/api-rs', target: 'PodGroup/ReplicaSet/api-rs', relation: 'owns' },
            { id: 'e5', source: 'PodGroup/ReplicaSet/api-rs', target: 'Secret/db-creds', relation: 'config' },
            { id: 'e6', source: 'PodGroup/ReplicaSet/api-rs', target: 'ServiceAccount/default', relation: 'config' },
            { id: 'e7', source: 'Deployment/unrelated', target: 'Pod/unrelated-1', relation: 'owns' },
            { id: 'e8', source: 'Pod/unrelated-1', target: 'ServiceAccount/default', relation: 'config' },
        ];

        const blast = computeBlastRadius('Secret/db-creds', nodes, edges);

        assert.equal(blast.totalImpacted, 5);
        assert.ok(blast.impactedNodeIds.has('PodGroup/ReplicaSet/api-rs'));
        assert.ok(blast.impactedNodeIds.has('ReplicaSet/api-rs'));
        assert.ok(blast.impactedNodeIds.has('Deployment/api'));
        assert.ok(blast.impactedNodeIds.has('Service/api-svc'));
        assert.ok(blast.impactedNodeIds.has('Ingress/web-ing'));
        assert.ok(!blast.impactedNodeIds.has('ServiceAccount/default'));
        assert.ok(!blast.impactedNodeIds.has('Deployment/unrelated'));
        assert.ok(!blast.impactedNodeIds.has('Pod/unrelated-1'));
    });

    it('computes Deployment and Ingress blast radii across ownership and routing edges', () => {
        const nodes: AnalysisNode[] = [
            { id: 'Ingress/web', resourceType: 'Ingress', name: 'web' },
            { id: 'Service/api', resourceType: 'Service', name: 'api' },
            { id: 'Deployment/api', resourceType: 'Deployment', name: 'api' },
            { id: 'Pod/api-1', resourceType: 'Pod', name: 'api-1' },
            { id: 'ConfigMap/cfg', resourceType: 'ConfigMap', name: 'cfg' },
        ];
        const edges: AnalysisEdge[] = [
            { id: 'e1', source: 'Ingress/web', target: 'Service/api', relation: 'routes' },
            { id: 'e2', source: 'Service/api', target: 'Pod/api-1', relation: 'routes' },
            { id: 'e3', source: 'Deployment/api', target: 'Pod/api-1', relation: 'owns' },
            { id: 'e4', source: 'Pod/api-1', target: 'ConfigMap/cfg', relation: 'config' },
        ];

        const depBlast = computeBlastRadius('Deployment/api', nodes, edges);
        assert.equal(depBlast.totalImpacted, 3);
        assert.ok(depBlast.impactedNodeIds.has('Pod/api-1'));
        assert.ok(depBlast.impactedNodeIds.has('Service/api'));
        assert.ok(depBlast.impactedNodeIds.has('Ingress/web'));
        assert.ok(!depBlast.impactedNodeIds.has('ConfigMap/cfg'));

        const ingBlast = computeBlastRadius('Ingress/web', nodes, edges);
        assert.equal(ingBlast.totalImpacted, 3);
        assert.ok(ingBlast.impactedNodeIds.has('Service/api'));
        assert.ok(ingBlast.impactedNodeIds.has('Pod/api-1'));
        assert.ok(ingBlast.impactedNodeIds.has('Deployment/api'));
    });

    it('detects missing Secret/ConfigMap/PVC, missing Ingress targets, 0 matching pods, 0 ready endpoints, and port mismatch', () => {
        const allItems = [
            {
                kind: 'Pod',
                metadata: { name: 'broken-pod', labels: { app: 'web' } },
                spec: {
                    containers: [
                        {
                            name: 'app',
                            ports: [{ containerPort: 8080 }],
                            envFrom: [
                                { secretRef: { name: 'missing-secret' } },
                                { secretRef: { name: 'optional-secret', optional: true } },
                            ],
                            env: [
                                { name: 'X', valueFrom: { configMapKeyRef: { name: 'missing-cm', key: 'k' } } },
                            ],
                        },
                    ],
                    volumes: [{ name: 'data', persistentVolumeClaim: { claimName: 'missing-pvc' } }],
                },
            },
            {
                kind: 'Service',
                metadata: { name: 'orphan-svc' },
                spec: { selector: { app: 'nobody' }, ports: [{ port: 80, targetPort: 8080 }] },
            },
            {
                kind: 'Service',
                metadata: { name: 'web-svc' },
                spec: {
                    selector: { app: 'web' },
                    ports: [
                        { port: 80, targetPort: 9090 },
                        { port: 8443, targetPort: 'https-missing' },
                    ],
                },
            },
            {
                kind: 'Ingress',
                metadata: { name: 'main-ing' },
                spec: {
                    tls: [{ secretName: 'missing-tls' }],
                    rules: [
                        {
                            http: {
                                paths: [{ path: '/', backend: { service: { name: 'ghost-svc' } } }],
                            },
                        },
                    ],
                },
            },
        ];

        const endpointsByName = new Map<string, any>([
            ['web-svc', { metadata: { name: 'web-svc' }, subsets: [] }],
        ]);

        const existingNodeIds = new Set([
            'Pod/broken-pod',
            'Service/orphan-svc',
            'Service/web-svc',
            'Ingress/main-ing',
        ]);

        const findings = detectBrokenLinks({
            allItems,
            endpointsByName,
            existingNodeIds,
            podNodeIdResolver: (pod) => `Pod/${pod.metadata.name}`,
        });

        const labels = findings.map((f) => `${f.sourceId} -> ${f.targetId} (${f.label})`);
        assert.ok(labels.some((l) => l.includes('Secret/missing-secret')));
        assert.ok(!labels.some((l) => l.includes('optional-secret')), 'optional refs should not be flagged broken');
        assert.ok(labels.some((l) => l.includes('ConfigMap/missing-cm')));
        assert.ok(labels.some((l) => l.includes('PersistentVolumeClaim/missing-pvc')));
        assert.ok(labels.some((l) => l.includes('Service/ghost-svc')));
        assert.ok(labels.some((l) => l.includes('Secret/missing-tls')));
        assert.ok(labels.some((l) => l.includes('Service/orphan-svc') && l.includes('0 matching pods')));
        assert.ok(labels.some((l) => l.includes('Service/web-svc') && l.includes('0 ready endpoints')));
        const numericPort = findings.find((f) => f.label === 'Undeclared port (:9090)');
        assert.equal(numericPort?.severity, 'warning');
        const namedPort = findings.find((f) => f.label === 'Missing port "https-missing"');
        assert.equal(namedPort?.severity, 'critical');
    });
});

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
    analyzeIngressConnectivity,
    analyzeServiceConnectivity,
    matchesLabelSelector,
    parseExternalNameTarget,
} from '../../diagnostics/connectivityChecker';

describe('connectivityChecker', () => {
    it('parses in-cluster ExternalName targets and ignores external internet domains', () => {
        assert.deepEqual(parseExternalNameTarget('db.data-ns.svc.cluster.local'), {
            serviceName: 'db',
            namespace: 'data-ns',
        });
        assert.deepEqual(parseExternalNameTarget('api.prod.svc'), {
            serviceName: 'api',
            namespace: 'prod',
        });
        assert.equal(parseExternalNameTarget('api.stripe.com'), null);
    });

    it('evaluates matchLabels and matchExpressions selectors accurately', () => {
        const selector = {
            matchLabels: { tier: 'backend' },
            matchExpressions: [
                { key: 'env', operator: 'In', values: ['prod', 'staging'] },
                { key: 'deprecated', operator: 'DoesNotExist' },
            ],
        };
        assert.equal(matchesLabelSelector(selector, { tier: 'backend', env: 'prod' }), true);
        assert.equal(matchesLabelSelector(selector, { tier: 'backend', env: 'dev' }), false);
        assert.equal(
            matchesLabelSelector(selector, { tier: 'backend', env: 'prod', deprecated: 'true' }),
            false
        );
    });

    it('detects cross-namespace NetworkPolicy allow vs block accurately', () => {
        const baseService = {
            metadata: { name: 'api-svc' },
            spec: {
                type: 'ClusterIP',
                clusterIP: '10.96.0.10',
                selector: { app: 'api' },
                ports: [{ port: 8080, targetPort: 8080, protocol: 'TCP' }],
            },
        };
        const pods = [
            {
                metadata: { name: 'api-1', labels: { app: 'api' } },
                spec: { containers: [{ name: 'api', ports: [{ containerPort: 8080 }] }] },
                status: { phase: 'Running' },
            },
        ];
        const endpoints = {
            subsets: [{ addresses: [{ ip: '10.244.0.5', targetRef: { name: 'api-1' } }], ports: [{ port: 8080 }] }],
        };
        const allowFrontendPolicy = {
            metadata: { name: 'allow-frontend' },
            spec: {
                podSelector: { matchLabels: { app: 'api' } },
                policyTypes: ['Ingress'],
                ingress: [
                    {
                        from: [
                            { namespaceSelector: { matchLabels: { team: 'web' } } },
                        ],
                    },
                ],
            },
        };

        // Blocked from namespace without matching label
        const blocked = analyzeServiceConnectivity({
            service: baseService,
            namespace: 'demo-app',
            sourceNamespace: 'kube-helper-test',
            sourceNamespaceLabels: { team: 'qa' },
            ingresses: [],
            secretsByName: new Map(),
            pods,
            endpoints,
            networkPolicies: [allowFrontendPolicy],
        });
        assert.equal(blocked.overallStatus, 'fail');
        const blockedNp = blocked.hops.find((h) => h.id === 'network-policy');
        assert.equal(blockedNp?.status, 'fail');
        assert.match(blockedNp?.title || '', /cross-ns/i);

        // Allowed from namespace with matching label
        const allowed = analyzeServiceConnectivity({
            service: baseService,
            namespace: 'demo-app',
            sourceNamespace: 'frontend',
            sourceNamespaceLabels: { team: 'web' },
            ingresses: [],
            secretsByName: new Map(),
            pods,
            endpoints,
            networkPolicies: [allowFrontendPolicy],
        });
        assert.equal(allowed.overallStatus, 'pass');
        assert.equal(allowed.hops.find((h) => h.id === 'network-policy')?.status, 'pass');
    });

    it('follows ExternalName across namespaces and warns on undeclared numeric targetPort', () => {
        const extSvc = {
            metadata: { name: 'pg-alias' },
            spec: { type: 'ExternalName', externalName: 'pgadmin-service.demo-app.svc.cluster.local' },
        };
        const targetSvc = {
            metadata: { name: 'pgadmin-service' },
            spec: {
                type: 'ClusterIP',
                selector: { app: 'pgadmin' },
                ports: [{ port: 8080, targetPort: 8080, protocol: 'TCP' }],
            },
        };
        const report = analyzeServiceConnectivity({
            service: extSvc,
            namespace: 'default',
            sourceNamespace: 'default',
            ingresses: [],
            secretsByName: new Map(),
            pods: [],
            networkPolicies: [],
            externalTarget: {
                serviceName: 'pgadmin-service',
                namespace: 'demo-app',
                service: targetSvc,
                pods: [
                    {
                        metadata: { name: 'pg-1', labels: { app: 'pgadmin' } },
                        spec: { containers: [{ name: 'pg', ports: [{ containerPort: 80 }] }] },
                        status: { phase: 'Running' },
                    },
                ],
                endpoints: { subsets: [{ addresses: [{ ip: '10.244.0.9' }], ports: [{ port: 8080 }] }] },
                networkPolicies: [],
            },
        });

        assert.deepEqual(report.resolvedExternalTarget, {
            serviceName: 'pgadmin-service',
            namespace: 'demo-app',
        });
        assert.equal(report.overallStatus, 'warn');
        assert.equal(report.hops.find((h) => h.id === 'port-mapping')?.status, 'warn');
        assert.equal(report.probeTargets[0].fqdn, 'pg-alias.default.svc.cluster.local');
    });

    it('flags missing backend Service and missing TLS Secret on Ingress checks', () => {
        const ingress = {
            metadata: { name: 'broken-ing' },
            spec: {
                ingressClassName: 'nginx',
                tls: [{ hosts: ['app.example.com'], secretName: 'missing-tls' }],
                rules: [
                    {
                        host: 'app.example.com',
                        http: {
                            paths: [
                                {
                                    path: '/',
                                    backend: { service: { name: 'ghost-svc', port: { number: 80 } } },
                                },
                            ],
                        },
                    },
                ],
            },
        };

        const report = analyzeIngressConnectivity({
            ingress,
            namespace: 'demo-app',
            sourceNamespace: 'demo-app',
            servicesByName: new Map(),
            endpointsByName: new Map(),
            secretsByName: new Map(),
            pods: [],
            networkPolicies: [],
        });

        assert.equal(report.overallStatus, 'fail');
        assert.equal(report.hops.find((h) => h.id === 'ingress-tls')?.status, 'fail');
        assert.equal(report.hops.find((h) => h.id === 'backend-services')?.status, 'fail');
    });
});

import {
    ConnectivityHop,
    ConnectivityHopStatus,
    ConnectivityProbeTarget,
    ConnectivityReport,
} from '../../common/rpcTypes';
import { inspectSecretObject } from '../support/secretInspector';

const EXTERNAL_SVC_RE = /^([a-z0-9-]+)\.([a-z0-9-]+)\.svc(?:\.[a-z0-9.-]+)?$/i;

export function parseExternalNameTarget(
    externalName: string | undefined
): { serviceName: string; namespace: string } | null {
    if (!externalName) {return null;}
    const match = externalName.trim().match(EXTERNAL_SVC_RE);
    if (!match) {return null;}
    return {
        serviceName: match[1],
        namespace: match[2],
    };
}

/**
 * Evaluates a Kubernetes LabelSelector (`matchLabels` + `matchExpressions`)
 * against a label map. An empty `{}` selector matches everything.
 */
export function matchesLabelSelector(
    selector: any,
    labels: Record<string, string> | undefined
): boolean {
    if (!selector || typeof selector !== 'object') {
        return true;
    }
    const labelMap = labels || {};

    if (selector.matchLabels && typeof selector.matchLabels === 'object') {
        for (const [k, v] of Object.entries(selector.matchLabels as Record<string, string>)) {
            if (labelMap[k] !== v) {
                return false;
            }
        }
    }

    if (Array.isArray(selector.matchExpressions)) {
        for (const expr of selector.matchExpressions) {
            const key: string = expr?.key;
            const op: string = expr?.operator;
            const values: string[] = Array.isArray(expr?.values) ? expr.values : [];
            const hasKey = Object.prototype.hasOwnProperty.call(labelMap, key);
            const val = labelMap[key];

            switch (op) {
                case 'In':
                    if (!hasKey || !values.includes(val)) {return false;}
                    break;
                case 'NotIn':
                    if (hasKey && values.includes(val)) {return false;}
                    break;
                case 'Exists':
                    if (!hasKey) {return false;}
                    break;
                case 'DoesNotExist':
                    if (hasKey) {return false;}
                    break;
            }
        }
    }

    return true;
}

function isIngressPolicy(policy: any): boolean {
    const types: string[] = Array.isArray(policy?.spec?.policyTypes) ? policy.spec.policyTypes : [];
    if (types.length > 0) {
        return types.includes('Ingress');
    }
    return true;
}

function evaluateIngressNetworkPolicies(params: {
    step: number;
    targetPods: any[];
    targetNamespace: string;
    sourceNamespace: string;
    sourceNamespaceLabels?: Record<string, string>;
    networkPolicies: any[];
}): ConnectivityHop {
    const {
        step,
        targetPods,
        targetNamespace,
        sourceNamespace,
        sourceNamespaceLabels,
        networkPolicies,
    } = params;
    const isCrossNs = sourceNamespace !== targetNamespace;
    const title = `NetworkPolicy (from ${sourceNamespace}${isCrossNs ? ' — cross-ns' : ''})`;

    if (targetPods.length === 0) {
        return {
            id: 'network-policy',
            step,
            title,
            status: 'info',
            summary: 'Skipped — no matching target pods to evaluate NetworkPolicies against.',
            details: [],
        };
    }

    const effectiveSourceLabels: Record<string, string> = {
        'kubernetes.io/metadata.name': sourceNamespace,
        ...(sourceNamespaceLabels || {}),
    };

    const selectingPolicies = networkPolicies.filter((np) => {
        if (!isIngressPolicy(np)) {return false;}
        return targetPods.some((pod) =>
            matchesLabelSelector(np?.spec?.podSelector, pod?.metadata?.labels)
        );
    });

    if (selectingPolicies.length === 0) {
        return {
            id: 'network-policy',
            step,
            title,
            status: 'pass',
            summary: `No Ingress NetworkPolicies restrict the target pod(s) in "${targetNamespace}".`,
            details: ['Default Kubernetes behavior allows inbound traffic from all namespaces.'],
        };
    }

    const allowingPolicies: string[] = [];
    const conditionalPolicies: string[] = [];
    const blockingPolicies: string[] = [];

    for (const np of selectingPolicies) {
        const npName = np?.metadata?.name || 'unnamed';
        const ingressRules: any[] = Array.isArray(np?.spec?.ingress) ? np.spec.ingress : [];

        if (ingressRules.length === 0) {
            blockingPolicies.push(`${npName} (default deny — empty ingress rules)`);
            continue;
        }

        let allowed = false;
        let conditionalNote: string | null = null;

        for (const rule of ingressRules) {
            const fromList: any[] = Array.isArray(rule?.from) ? rule.from : [];
            if (fromList.length === 0) {
                allowed = true;
                break;
            }
            for (const peer of fromList) {
                if (peer?.namespaceSelector && peer?.podSelector) {
                    if (matchesLabelSelector(peer.namespaceSelector, effectiveSourceLabels)) {
                        conditionalNote = `${npName} allows pods matching podSelector in "${sourceNamespace}"`;
                    }
                } else if (peer?.namespaceSelector) {
                    if (matchesLabelSelector(peer.namespaceSelector, effectiveSourceLabels)) {
                        allowed = true;
                        break;
                    }
                } else if (peer?.podSelector) {
                    if (!isCrossNs) {
                        const isMatchAll =
                            Object.keys(peer.podSelector.matchLabels || {}).length === 0 &&
                            (!peer.podSelector.matchExpressions || peer.podSelector.matchExpressions.length === 0);
                        if (isMatchAll) {
                            allowed = true;
                            break;
                        }
                        conditionalNote = `${npName} restricts same-namespace callers via podSelector`;
                    }
                } else if (peer?.ipBlock) {
                    conditionalNote = `${npName} allows CIDR ${peer.ipBlock.cidr || 'ipBlock'}`;
                }
            }
            if (allowed) {break;}
        }

        if (allowed) {
            allowingPolicies.push(npName);
        } else if (conditionalNote) {
            conditionalPolicies.push(conditionalNote);
        } else {
            blockingPolicies.push(npName);
        }
    }

    if (allowingPolicies.length > 0) {
        return {
            id: 'network-policy',
            step,
            title,
            status: 'pass',
            summary: `Inbound traffic from "${sourceNamespace}" is allowed by NetworkPolicy.`,
            details: [
                `Allowed by: ${allowingPolicies.join(', ')}`,
                ...(blockingPolicies.length > 0
                    ? [`Other policies evaluated: ${blockingPolicies.join(', ')}`]
                    : []),
            ],
        };
    }

    if (conditionalPolicies.length > 0) {
        return {
            id: 'network-policy',
            step,
            title,
            status: 'warn',
            summary: `Traffic from "${sourceNamespace}" is conditionally allowed (depends on caller pod labels or CIDR).`,
            details: conditionalPolicies,
            suggestion: 'Verify caller pod labels match the NetworkPolicy podSelector, or run Live Probe to confirm.',
        };
    }

    return {
        id: 'network-policy',
        step,
        title,
        status: 'fail',
        summary: `Inbound traffic from "${sourceNamespace}" is likely blocked by Ingress NetworkPolicy.`,
        details: blockingPolicies.map((p) => `Restricting policy: ${p}`),
        suggestion: isCrossNs
            ? `Add a namespaceSelector matching "${sourceNamespace}" (e.g. kubernetes.io/metadata.name: ${sourceNamespace}) to an Ingress NetworkPolicy in "${targetNamespace}".`
            : `Add an ingress rule permitting same-namespace pods in "${targetNamespace}".`,
    };
}

function inspectTlsSecretsHop(params: {
    step: number;
    ingresses: any[];
    secretsByName: Map<string, any>;
    now?: Date;
}): { status: ConnectivityHopStatus; details: string[]; suggestion?: string } {
    const { ingresses, secretsByName, now } = params;
    const details: string[] = [];
    let status: ConnectivityHopStatus = 'pass';
    let suggestion: string | undefined;

    for (const ing of ingresses) {
        const ingName = ing?.metadata?.name || 'ingress';
        const tlsEntries: any[] = Array.isArray(ing?.spec?.tls) ? ing.spec.tls : [];
        for (const tls of tlsEntries) {
            const secretName: string | undefined = tls?.secretName;
            if (!secretName) {continue;}
            const secret = secretsByName.get(secretName);
            if (!secret) {
                status = 'fail';
                details.push(`Ingress/${ingName}: TLS Secret "${secretName}" not found`);
                suggestion = `Create or fix TLS Secret "${secretName}" in this namespace.`;
                continue;
            }
            const inspected = inspectSecretObject(secret, now);
            if (inspected.tlsKeyMatch === false) {
                status = 'fail';
                details.push(`Ingress/${ingName}: TLS Secret "${secretName}" has mismatched tls.crt and tls.key`);
                suggestion = `Re-issue or replace TLS Secret "${secretName}" with a matching cert/key pair.`;
            }
            const leaf = inspected.certificates[0]?.certs[0];
            if (!leaf) {
                if (status !== 'fail') {status = 'warn';}
                details.push(`Ingress/${ingName}: TLS Secret "${secretName}" contains no parseable X.509 certificate`);
            } else if (leaf.status === 'expired' || leaf.status === 'not_yet_valid') {
                status = 'fail';
                details.push(
                    `Ingress/${ingName}: TLS cert "${secretName}" is ${leaf.status.replace(/_/g, ' ')} (${leaf.validTo})`
                );
                suggestion = `Renew TLS certificate in Secret "${secretName}".`;
            } else if (leaf.status === 'expiring_soon') {
                if (status === 'pass') {status = 'warn';}
                details.push(
                    `Ingress/${ingName}: TLS cert "${secretName}" expires in ${leaf.daysUntilExpiry} day(s)`
                );
            } else {
                details.push(
                    `Ingress/${ingName}: TLS cert "${secretName}" valid (${leaf.daysUntilExpiry}d remaining)`
                );
            }
        }
    }

    return { status, details, suggestion };
}

function worstStatus(hops: ConnectivityHop[]): ConnectivityHopStatus {
    if (hops.some((h) => h.status === 'fail')) {return 'fail';}
    if (hops.some((h) => h.status === 'warn')) {return 'warn';}
    if (hops.some((h) => h.status === 'pass')) {return 'pass';}
    return 'info';
}

export interface ServiceConnectivityInput {
    service: any;
    namespace: string;
    sourceNamespace: string;
    sourceNamespaceLabels?: Record<string, string>;
    ingresses: any[];
    secretsByName: Map<string, any>;
    pods: any[];
    endpoints?: any;
    networkPolicies: any[];
    /** Populated when `service` is `type: ExternalName` pointing to another in-cluster Service. */
    externalTarget?: {
        serviceName: string;
        namespace: string;
        service?: any;
        pods: any[];
        endpoints?: any;
        networkPolicies: any[];
    };
    now?: Date;
}

export function analyzeServiceConnectivity(input: ServiceConnectivityInput): ConnectivityReport {
    const svcName: string = input.service?.metadata?.name || 'unknown';
    const svcNs = input.namespace;
    const sourceNs = input.sourceNamespace || svcNs;
    const hops: ConnectivityHop[] = [];
    const probeTargets: ConnectivityProbeTarget[] = [];

    // Hop 1: Ingresses & TLS targeting this Service
    const matchingIngresses = input.ingresses.filter((ing) =>
        (Array.isArray(ing?.spec?.rules) ? ing.spec.rules : []).some((rule: any) =>
            (Array.isArray(rule?.http?.paths) ? rule.http.paths : []).some(
                (p: any) => p?.backend?.service?.name === svcName
            )
        )
    );

    if (matchingIngresses.length === 0) {
        hops.push({
            id: 'ingress-tls',
            step: 1,
            title: 'Ingress & TLS',
            status: 'info',
            summary: 'No Ingress routes to this Service (cluster-internal only).',
            details: [],
        });
    } else {
        const routeDetails: string[] = [];
        for (const ing of matchingIngresses) {
            const ingName = ing?.metadata?.name || 'ingress';
            for (const rule of Array.isArray(ing?.spec?.rules) ? ing.spec.rules : []) {
                const host = rule?.host || '*';
                for (const p of Array.isArray(rule?.http?.paths) ? rule.http.paths : []) {
                    if (p?.backend?.service?.name === svcName) {
                        routeDetails.push(`Ingress/${ingName}: ${host}${p.path || '/'}`);
                    }
                }
            }
        }
        const tlsCheck = inspectTlsSecretsHop({
            step: 1,
            ingresses: matchingIngresses,
            secretsByName: input.secretsByName,
            now: input.now,
        });
        hops.push({
            id: 'ingress-tls',
            step: 1,
            title: 'Ingress & TLS',
            status: tlsCheck.status,
            summary:
                tlsCheck.status === 'fail'
                    ? 'Ingress TLS configuration has a critical error.'
                    : tlsCheck.status === 'warn'
                      ? `Exposed by ${matchingIngresses.length} Ingress(es) with TLS warnings.`
                      : `Exposed by ${matchingIngresses.length} Ingress(es).`,
            details: [...routeDetails, ...tlsCheck.details],
            suggestion: tlsCheck.suggestion,
        });
    }

    // Hop 2: Service Spec / ExternalName resolution
    const svcType: string = input.service?.spec?.type || 'ClusterIP';
    const clusterIP: string | undefined = input.service?.spec?.clusterIP;
    const externalName: string | undefined = input.service?.spec?.externalName;
    let resolvedExternalTarget: { serviceName: string; namespace: string } | undefined;

    let effectiveService = input.service;
    let effectiveNs = svcNs;
    let effectivePods = input.pods;
    let effectiveEndpoints = input.endpoints;
    let effectiveNetPols = input.networkPolicies;

    if (svcType === 'ExternalName') {
        const parsedTarget = parseExternalNameTarget(externalName);
        if (!parsedTarget) {
            hops.push({
                id: 'service-spec',
                step: 2,
                title: 'Service Spec (ExternalName)',
                status: externalName ? 'info' : 'fail',
                summary: externalName
                    ? `Delegates via DNS CNAME to external host "${externalName}".`
                    : 'ExternalName Service has no spec.externalName configured.',
                details: externalName ? [`externalName: ${externalName}`] : [],
                suggestion: externalName
                    ? 'Run Live Probe to verify external DNS and TCP reachability from the cluster.'
                    : 'Set spec.externalName on this Service.',
            });
            const ports: any[] = Array.isArray(input.service?.spec?.ports) ? input.service.spec.ports : [];
            if (externalName) {
                const probePort = typeof ports[0]?.port === 'number' ? ports[0].port : 443;
                probeTargets.push({
                    fqdn: externalName,
                    port: probePort,
                    protocol: 'TCP',
                    label: `${externalName}:${probePort}`,
                    sourceNamespace: sourceNs,
                });
            }
            const overall = worstStatus(hops);
            return {
                targetKind: 'Service',
                targetName: svcName,
                targetNamespace: svcNs,
                sourceNamespace: sourceNs,
                overallStatus: overall,
                headline: hops.find((h) => h.status === 'fail')?.summary || `ExternalName -> ${externalName || '(unset)'}`,
                hops,
                probeTargets,
            };
        }

        resolvedExternalTarget = parsedTarget;
        if (!input.externalTarget?.service) {
            hops.push({
                id: 'service-spec',
                step: 2,
                title: 'Service Spec (Cross-Namespace ExternalName)',
                status: 'fail',
                summary: `ExternalName points to "${parsedTarget.namespace}/${parsedTarget.serviceName}", which was not found.`,
                details: [`externalName: ${externalName}`],
                suggestion: `Verify Service "${parsedTarget.serviceName}" exists in namespace "${parsedTarget.namespace}".`,
            });
            const overall = worstStatus(hops);
            return {
                targetKind: 'Service',
                targetName: svcName,
                targetNamespace: svcNs,
                sourceNamespace: sourceNs,
                overallStatus: overall,
                headline: `Target Service ${parsedTarget.namespace}/${parsedTarget.serviceName} not found`,
                hops,
                probeTargets,
                resolvedExternalTarget,
            };
        }

        hops.push({
            id: 'service-spec',
            step: 2,
            title: 'Service Spec (Cross-Namespace ExternalName)',
            status: 'pass',
            summary: `Follows ExternalName to Service "${parsedTarget.namespace}/${parsedTarget.serviceName}".`,
            details: [`externalName: ${externalName}`],
        });
        effectiveService = input.externalTarget.service;
        effectiveNs = parsedTarget.namespace;
        effectivePods = input.externalTarget.pods;
        effectiveEndpoints = input.externalTarget.endpoints;
        effectiveNetPols = input.externalTarget.networkPolicies;
    } else {
        const selector: Record<string, string> | undefined = input.service?.spec?.selector;
        const selectorStr = selector
            ? Object.entries(selector)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(', ')
            : '(none)';
        hops.push({
            id: 'service-spec',
            step: 2,
            title: 'Service Spec',
            status: 'pass',
            summary: `${svcType}${clusterIP ? ` (${clusterIP})` : ''} · Selector: ${selectorStr}`,
            details: [
                `FQDN: ${svcName}.${svcNs}.svc.cluster.local`,
                ...(clusterIP === 'None' ? ['Headless Service (returns pod IPs directly via DNS)'] : []),
            ],
        });
    }

    // Build live probe targets for TCP ports
    const effectiveSvcName: string = effectiveService?.metadata?.name || svcName;
    const svcPorts: any[] = Array.isArray(effectiveService?.spec?.ports) ? effectiveService.spec.ports : [];
    for (const sp of svcPorts) {
        const proto = String(sp?.protocol || 'TCP').toUpperCase();
        if (proto === 'TCP' && typeof sp?.port === 'number') {
            const fqdn = `${svcName}.${svcNs}.svc.cluster.local`;
            probeTargets.push({
                fqdn,
                port: sp.port,
                protocol: proto,
                label: `${sp.name ? `${sp.name} ` : ''}:${sp.port} -> ${sp.targetPort ?? sp.port}`,
                sourceNamespace: sourceNs,
            });
        }
    }

    // Hop 3: Matching Pods
    const selector: Record<string, string> | undefined = effectiveService?.spec?.selector;
    let matchingPods: any[] = [];
    if (!selector || Object.keys(selector).length === 0) {
        hops.push({
            id: 'matching-pods',
            step: 3,
            title: 'Matching Pods',
            status: 'info',
            summary: 'Service has no pod selector (uses manual Endpoints).',
            details: [],
        });
    } else {
        matchingPods = effectivePods.filter((pod) => {
            const labels = pod?.metadata?.labels;
            if (!labels) {return false;}
            return Object.entries(selector).every(([k, v]) => labels[k] === v);
        });

        if (matchingPods.length === 0) {
            const selStr = Object.entries(selector)
                .map(([k, v]) => `${k}=${v}`)
                .join(',');
            hops.push({
                id: 'matching-pods',
                step: 3,
                title: 'Matching Pods',
                status: 'fail',
                summary: `0 pods in "${effectiveNs}" match selector "${selStr}".`,
                details: [`Target namespace: ${effectiveNs}`, `Selector: ${selStr}`],
                suggestion: 'Compare Service spec.selector against the target Deployment/Pod labels.',
            });
        } else {
            const podList = matchingPods
                .slice(0, 6)
                .map((p) => `${p?.metadata?.name} (${p?.status?.phase || 'Unknown'})`);
            hops.push({
                id: 'matching-pods',
                step: 3,
                title: 'Matching Pods',
                status: 'pass',
                summary: `${matchingPods.length} pod(s) matched in "${effectiveNs}".`,
                details: podList,
            });
        }
    }

    // Hop 4: Ready Endpoints
    const subsets: any[] = Array.isArray(effectiveEndpoints?.subsets) ? effectiveEndpoints.subsets : [];
    const readyAddresses: string[] = [];
    const notReadyAddresses: string[] = [];
    for (const s of subsets) {
        const epPorts: number[] = (Array.isArray(s?.ports) ? s.ports : [])
            .map((p: any) => p?.port)
            .filter((p: unknown): p is number => typeof p === 'number');
        const portSuffix = epPorts.length > 0 ? `:${epPorts.join(',')}` : '';
        for (const a of Array.isArray(s?.addresses) ? s.addresses : []) {
            readyAddresses.push(`${a.ip}${portSuffix}${a.targetRef?.name ? ` (${a.targetRef.name})` : ''}`);
        }
        for (const a of Array.isArray(s?.notReadyAddresses) ? s.notReadyAddresses : []) {
            notReadyAddresses.push(`${a.ip}${portSuffix}${a.targetRef?.name ? ` (${a.targetRef.name})` : ''}`);
        }
    }

    if (readyAddresses.length === 0) {
        hops.push({
            id: 'ready-endpoints',
            step: 4,
            title: 'Ready Endpoints',
            status: 'fail',
            summary: `Service "${effectiveSvcName}" has 0 ready endpoints (${notReadyAddresses.length} not ready).`,
            details:
                notReadyAddresses.length > 0
                    ? notReadyAddresses.slice(0, 6).map((a) => `Not ready: ${a}`)
                    : ['No ready addresses in Endpoints object.'],
            suggestion:
                notReadyAddresses.length > 0
                    ? 'Target pods exist but failed readiness checks — diagnose the pods and check readinessProbe.'
                    : 'Verify selector labels and confirm target pods are Running and Ready.',
        });
    } else if (notReadyAddresses.length > 0) {
        hops.push({
            id: 'ready-endpoints',
            step: 4,
            title: 'Ready Endpoints',
            status: 'warn',
            summary: `${readyAddresses.length} ready endpoint(s), ${notReadyAddresses.length} not ready.`,
            details: [
                ...readyAddresses.slice(0, 4).map((a) => `Ready: ${a}`),
                ...notReadyAddresses.slice(0, 4).map((a) => `Not ready: ${a}`),
            ],
            suggestion: 'Some backend pods are unready — traffic is routed only to ready endpoints.',
        });
    } else {
        hops.push({
            id: 'ready-endpoints',
            step: 4,
            title: 'Ready Endpoints',
            status: 'pass',
            summary: `${readyAddresses.length} ready endpoint address(es).`,
            details: readyAddresses.slice(0, 6),
        });
    }

    // Hop 5: Port Mapping
    if (svcPorts.length === 0) {
        hops.push({
            id: 'port-mapping',
            step: 5,
            title: 'Port Mapping',
            status: 'warn',
            summary: 'Service declares no ports.',
            details: [],
        });
    } else {
        const declaredPorts = new Set<number>();
        const declaredNames = new Set<string>();
        for (const pod of matchingPods) {
            for (const c of Array.isArray(pod?.spec?.containers) ? pod.spec.containers : []) {
                for (const cp of Array.isArray(c?.ports) ? c.ports : []) {
                    if (typeof cp?.containerPort === 'number') {declaredPorts.add(cp.containerPort);}
                    if (typeof cp?.name === 'string') {declaredNames.add(cp.name);}
                }
            }
        }

        const details: string[] = [];
        let portStatus: ConnectivityHopStatus = 'pass';
        let suggestion: string | undefined;

        for (const sp of svcPorts) {
            const tp = sp?.targetPort ?? sp?.port;
            const proto = sp?.protocol || 'TCP';
            if (declaredPorts.size > 0 || declaredNames.size > 0) {
                if (typeof tp === 'string' && !declaredNames.has(tp)) {
                    portStatus = 'fail';
                    details.push(`Port ${sp.port}/${proto} -> named targetPort "${tp}" NOT FOUND on containers`);
                    suggestion = `Define a containerPort named "${tp}" on the target pods or change targetPort to a numeric port.`;
                    continue;
                }
                if (typeof tp === 'number' && !declaredPorts.has(tp)) {
                    if (portStatus !== 'fail') {portStatus = 'warn';}
                    details.push(
                        `Port ${sp.port}/${proto} -> targetPort ${tp} (not listed in containerPorts: ${Array.from(declaredPorts).join(', ')})`
                    );
                    suggestion =
                        suggestion ||
                        `Numeric targetPort ${tp} still routes if the app listens on ${tp}, but updating containerPort keeps manifests accurate.`;
                    continue;
                }
            }
            details.push(`Port ${sp.port}/${proto} -> targetPort ${tp}`);
        }

        hops.push({
            id: 'port-mapping',
            step: 5,
            title: 'Port Mapping',
            status: portStatus,
            summary:
                portStatus === 'fail'
                    ? 'Named targetPort cannot be resolved on target containers.'
                    : portStatus === 'warn'
                      ? 'Service targetPort is not declared in pod containerPorts.'
                      : `All ${svcPorts.length} Service port(s) match container declarations.`,
            details,
            suggestion,
        });
    }

    // Hop 6: NetworkPolicy (supports cross-namespace source!)
    hops.push(
        evaluateIngressNetworkPolicies({
            step: 6,
            targetPods: matchingPods,
            targetNamespace: effectiveNs,
            sourceNamespace: sourceNs,
            sourceNamespaceLabels: input.sourceNamespaceLabels,
            networkPolicies: effectiveNetPols,
        })
    );

    const overallStatus = worstStatus(hops);
    const firstIssue = hops.find((h) => h.status === 'fail') || hops.find((h) => h.status === 'warn');
    const headline = firstIssue
        ? `${firstIssue.title}: ${firstIssue.summary}`
        : `All connectivity checks passed for ${svcNs}/${svcName}`;

    return {
        targetKind: 'Service',
        targetName: svcName,
        targetNamespace: svcNs,
        sourceNamespace: sourceNs,
        overallStatus,
        headline,
        hops,
        probeTargets,
        resolvedExternalTarget,
    };
}

export interface IngressConnectivityInput {
    ingress: any;
    namespace: string;
    sourceNamespace: string;
    sourceNamespaceLabels?: Record<string, string>;
    servicesByName: Map<string, any>;
    endpointsByName: Map<string, any>;
    secretsByName: Map<string, any>;
    pods: any[];
    networkPolicies: any[];
    now?: Date;
}

export function analyzeIngressConnectivity(input: IngressConnectivityInput): ConnectivityReport {
    const ingName: string = input.ingress?.metadata?.name || 'unknown';
    const ns = input.namespace;
    const sourceNs = input.sourceNamespace || ns;
    const hops: ConnectivityHop[] = [];
    const probeTargets: ConnectivityProbeTarget[] = [];

    // Hop 1: Ingress Rules & Class
    const className =
        input.ingress?.spec?.ingressClassName ||
        input.ingress?.metadata?.annotations?.['kubernetes.io/ingress.class'];
    const lbIngresses: any[] = Array.isArray(input.ingress?.status?.loadBalancer?.ingress)
        ? input.ingress.status.loadBalancer.ingress
        : [];
    const addresses = lbIngresses.map((lb) => lb?.ip || lb?.hostname).filter(Boolean);

    const backends: Array<{ host: string; path: string; serviceName: string; servicePort?: number | string }> = [];
    for (const rule of Array.isArray(input.ingress?.spec?.rules) ? input.ingress.spec.rules : []) {
        const host = rule?.host || '*';
        for (const p of Array.isArray(rule?.http?.paths) ? rule.http.paths : []) {
            if (p?.backend?.service?.name) {
                backends.push({
                    host,
                    path: p.path || '/',
                    serviceName: p.backend.service.name,
                    servicePort: p.backend.service.port?.number ?? p.backend.service.port?.name,
                });
            }
        }
    }

    hops.push({
        id: 'ingress-rules',
        step: 1,
        title: 'Ingress Rules & Class',
        status: backends.length === 0 ? 'fail' : !className ? 'warn' : 'pass',
        summary:
            backends.length === 0
                ? 'Ingress defines no backend service rules.'
                : `${backends.length} route(s) configured${className ? ` (class: ${className})` : ' (no ingressClassName set)'}.`,
        details: [
            ...(addresses.length > 0 ? [`LoadBalancer Address: ${addresses.join(', ')}`] : ['No LoadBalancer address assigned yet']),
            ...backends.map((b) => `${b.host}${b.path} -> ${b.serviceName}:${b.servicePort ?? '?'}`),
        ],
        suggestion:
            backends.length === 0
                ? 'Add at least one HTTP rule pointing to a backend Service.'
                : !className
                  ? 'Ensure a default IngressClass exists or set spec.ingressClassName explicitly.'
                  : undefined,
    });

    // Hop 2: TLS Certificates
    const tlsEntries: any[] = Array.isArray(input.ingress?.spec?.tls) ? input.ingress.spec.tls : [];
    if (tlsEntries.length === 0) {
        hops.push({
            id: 'ingress-tls',
            step: 2,
            title: 'TLS Certificates',
            status: 'info',
            summary: 'No TLS configured on this Ingress (HTTP only).',
            details: [],
        });
    } else {
        const tlsCheck = inspectTlsSecretsHop({
            step: 2,
            ingresses: [input.ingress],
            secretsByName: input.secretsByName,
            now: input.now,
        });
        hops.push({
            id: 'ingress-tls',
            step: 2,
            title: 'TLS Certificates',
            status: tlsCheck.status,
            summary:
                tlsCheck.status === 'fail'
                    ? 'One or more TLS Secrets are missing, expired, or mismatched.'
                    : tlsCheck.status === 'warn'
                      ? 'TLS certificates have warnings.'
                      : `All ${tlsEntries.length} TLS configuration(s) valid.`,
            details: tlsCheck.details,
            suggestion: tlsCheck.suggestion,
        });
    }

    // Hop 3: Backend Services & Ports
    const uniqueSvcNames = Array.from(new Set(backends.map((b) => b.serviceName)));
    const svcDetails: string[] = [];
    let svcStatus: ConnectivityHopStatus = uniqueSvcNames.length === 0 ? 'fail' : 'pass';
    let svcSuggestion: string | undefined;

    for (const b of backends) {
        const svc = input.servicesByName.get(b.serviceName);
        if (!svc) {
            svcStatus = 'fail';
            svcDetails.push(`Service/${b.serviceName} NOT FOUND in "${ns}"`);
            svcSuggestion = `Create missing backend Service "${b.serviceName}" or fix the Ingress backend name.`;
            continue;
        }
        const ports: any[] = Array.isArray(svc?.spec?.ports) ? svc.spec.ports : [];
        const matchedPort = ports.find(
            (p) =>
                (typeof b.servicePort === 'number' && p?.port === b.servicePort) ||
                (typeof b.servicePort === 'string' && p?.name === b.servicePort)
        );
        if (b.servicePort !== undefined && !matchedPort) {
            svcStatus = 'fail';
            svcDetails.push(
                `Service/${b.serviceName} does not expose port "${b.servicePort}" (has: ${ports.map((p) => p.port).join(', ') || 'none'})`
            );
            svcSuggestion = `Align Ingress backend service.port with Service/${b.serviceName} spec.ports.`;
        } else {
            const portNum = matchedPort?.port ?? (typeof b.servicePort === 'number' ? b.servicePort : ports[0]?.port);
            svcDetails.push(`Service/${b.serviceName}:${b.servicePort ?? portNum ?? '?'} OK`);
            if (typeof portNum === 'number') {
                const fqdn = `${b.serviceName}.${ns}.svc.cluster.local`;
                if (!probeTargets.some((t) => t.fqdn === fqdn && t.port === portNum)) {
                    probeTargets.push({
                        fqdn,
                        port: portNum,
                        protocol: 'TCP',
                        label: `${b.serviceName}:${portNum}`,
                        sourceNamespace: sourceNs,
                    });
                }
            }
        }
    }

    hops.push({
        id: 'backend-services',
        step: 3,
        title: 'Backend Services & Ports',
        status: svcStatus,
        summary:
            svcStatus === 'fail'
                ? 'One or more backend Services or ports are missing.'
                : `All ${uniqueSvcNames.length} backend Service(s) and ports verified.`,
        details: svcDetails,
        suggestion: svcSuggestion,
    });

    // Hop 4: Backend Endpoints Readiness
    const epDetails: string[] = [];
    let epStatus: ConnectivityHopStatus = uniqueSvcNames.length === 0 ? 'fail' : 'pass';
    const allTargetPods: any[] = [];

    for (const sName of uniqueSvcNames) {
        const svc = input.servicesByName.get(sName);
        if (!svc) {continue;}
        const sel: Record<string, string> | undefined = svc?.spec?.selector;
        if (sel && Object.keys(sel).length > 0) {
            for (const pod of input.pods) {
                const labels = pod?.metadata?.labels;
                if (labels && Object.entries(sel).every(([k, v]) => labels[k] === v)) {
                    allTargetPods.push(pod);
                }
            }
        }
        const ep = input.endpointsByName.get(sName);
        const subsets: any[] = Array.isArray(ep?.subsets) ? ep.subsets : [];
        const readyCount = subsets.reduce(
            (sum, s) => sum + (Array.isArray(s?.addresses) ? s.addresses.length : 0),
            0
        );
        if (readyCount === 0) {
            epStatus = 'fail';
            epDetails.push(`Service/${sName}: 0 ready endpoints`);
        } else {
            epDetails.push(`Service/${sName}: ${readyCount} ready endpoint(s)`);
        }
    }

    hops.push({
        id: 'backend-endpoints',
        step: 4,
        title: 'Backend Ready Endpoints',
        status: epStatus,
        summary:
            epStatus === 'fail'
                ? 'One or more backend Services have 0 ready endpoints.'
                : 'All backend Services have ready pod endpoints.',
        details: epDetails,
        suggestion:
            epStatus === 'fail'
                ? 'Open the failing backend Service Connectivity tab or diagnose its target pods.'
                : undefined,
    });

    // Hop 5: NetworkPolicy
    hops.push(
        evaluateIngressNetworkPolicies({
            step: 5,
            targetPods: allTargetPods,
            targetNamespace: ns,
            sourceNamespace: sourceNs,
            sourceNamespaceLabels: input.sourceNamespaceLabels,
            networkPolicies: input.networkPolicies,
        })
    );

    const overallStatus = worstStatus(hops);
    const firstIssue = hops.find((h) => h.status === 'fail') || hops.find((h) => h.status === 'warn');
    const headline = firstIssue
        ? `${firstIssue.title}: ${firstIssue.summary}`
        : `All connectivity checks passed for Ingress/${ingName}`;

    return {
        targetKind: 'Ingress',
        targetName: ingName,
        targetNamespace: ns,
        sourceNamespace: sourceNs,
        overallStatus,
        headline,
        hops,
        probeTargets,
    };
}

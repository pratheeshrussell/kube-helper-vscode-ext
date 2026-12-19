export type GraphEdgeRelation = 'owns' | 'routes' | 'config' | 'scales' | 'broken';

export interface AnalysisNode {
    id: string;
    resourceType: string;
    name: string;
    isMissing?: boolean;
}

export interface AnalysisEdge {
    id: string;
    source: string;
    target: string;
    relation?: GraphEdgeRelation;
    isBroken?: boolean;
}

export interface BlastRadiusResult {
    targetId: string;
    impactedNodeIds: Set<string>;
    impactedEdgeIds: Set<string>;
    countsByKind: Record<string, number>;
    totalImpacted: number;
    summaryText: string;
}

export interface BrokenLinkFinding {
    id: string;
    sourceId: string;
    targetId: string;
    targetKind: string;
    targetName: string;
    label: string;
    reason: string;
    severity: 'critical' | 'warning';
    createMissingNode: boolean;
}

const PROVIDER_KINDS = new Set([
    'secret',
    'configmap',
    'persistentvolumeclaim',
    'serviceaccount',
]);

const NETWORK_KINDS = new Set([
    'service',
    'ingress',
    'gateway',
    'httproute',
    'virtualservice',
]);

function isProviderKind(kind: string): boolean {
    return PROVIDER_KINDS.has(kind.toLowerCase());
}

function isNetworkKind(kind: string): boolean {
    return NETWORK_KINDS.has(kind.toLowerCase());
}

/**
 * Computes the semantic blast radius when `targetNodeId` fails or changes:
 * - Provider (Secret/ConfigMap/PVC/ServiceAccount): traces consumers, owning
 *   controllers, and Services/Ingresses exposing those consumers (never bleeds
 *   sideways into unrelated workloads sharing another provider).
 * - Workload / Pod / Controller / HPA: traces owned descendants plus upstream
 *   owners, Services, and Ingresses exposing it.
 * - Network (Service/Ingress/Gateway): traces upstream entry points and
 *   downstream Services/Pods plus their owning controllers.
 */
export function computeBlastRadius(
    targetNodeId: string,
    nodes: AnalysisNode[],
    edges: AnalysisEdge[]
): BlastRadiusResult {
    const nodeById = new Map<string, AnalysisNode>();
    for (const n of nodes) {
        nodeById.set(n.id, n);
    }

    const targetNode = nodeById.get(targetNodeId);
    const impactedNodeIds = new Set<string>();
    const impactedEdgeIds = new Set<string>();

    if (!targetNode) {
        return {
            targetId: targetNodeId,
            impactedNodeIds,
            impactedEdgeIds,
            countsByKind: {},
            totalImpacted: 0,
            summaryText: 'No impacted resources',
        };
    }

    const outEdges = new Map<string, AnalysisEdge[]>();
    const inEdges = new Map<string, AnalysisEdge[]>();
    for (const e of edges) {
        if (!outEdges.has(e.source)) outEdges.set(e.source, []);
        outEdges.get(e.source)!.push(e);
        if (!inEdges.has(e.target)) inEdges.set(e.target, []);
        inEdges.get(e.target)!.push(e);
    }

    const markNode = (id: string) => {
        if (id !== targetNodeId && nodeById.has(id)) {
            impactedNodeIds.add(id);
        }
    };

    const markEdge = (edge: AnalysisEdge) => {
        impactedEdgeIds.add(edge.id);
    };

    // Walk upstream along owns / routes / scales (never crossing config edges sideways)
    const walkUpstreamExposure = (startIds: Iterable<string>) => {
        const visited = new Set<string>(startIds);
        const queue = Array.from(visited);
        while (queue.length > 0) {
            const curr = queue.shift()!;
            for (const e of inEdges.get(curr) || []) {
                const rel = e.relation || 'owns';
                if (rel === 'config') continue;
                const src = nodeById.get(e.source);
                if (!src || isProviderKind(src.resourceType)) continue;
                markEdge(e);
                if (!visited.has(e.source)) {
                    visited.add(e.source);
                    markNode(e.source);
                    queue.push(e.source);
                }
            }
        }
    };

    // Walk downstream along owns / routes / scales (never jumping into providers)
    const walkDownstreamWorkloads = (startIds: Iterable<string>, allowedRels: Set<GraphEdgeRelation>) => {
        const visited = new Set<string>(startIds);
        const queue = Array.from(visited);
        while (queue.length > 0) {
            const curr = queue.shift()!;
            for (const e of outEdges.get(curr) || []) {
                const rel = e.relation || 'owns';
                if (!allowedRels.has(rel)) continue;
                const dst = nodeById.get(e.target);
                if (!dst || isProviderKind(dst.resourceType)) continue;
                markEdge(e);
                if (!visited.has(e.target)) {
                    visited.add(e.target);
                    markNode(e.target);
                    queue.push(e.target);
                }
            }
        }
        return visited;
    };

    const targetKind = targetNode.resourceType;

    if (isProviderKind(targetKind)) {
        // Direct consumers referencing this provider (Pod/PodGroup/Ingress -> Provider)
        const consumers = new Set<string>();
        for (const e of inEdges.get(targetNodeId) || []) {
            markEdge(e);
            markNode(e.source);
            consumers.add(e.source);
        }
        // Trace controllers & Services/Ingresses exposing those consumers
        walkUpstreamExposure(consumers);
        // Also if an Ingress was impacted (e.g. TLS Secret), trace its downstream Services/Pods
        const ingressConsumers = Array.from(consumers).filter((id) => {
            const n = nodeById.get(id);
            return n && isNetworkKind(n.resourceType);
        });
        if (ingressConsumers.length > 0) {
            walkDownstreamWorkloads(ingressConsumers, new Set(['routes', 'broken']));
        }
    } else if (isNetworkKind(targetKind)) {
        // Upstream (e.g. Ingress -> Service)
        walkUpstreamExposure([targetNodeId]);
        // Downstream (Service -> Pod/PodGroup, Ingress -> Service -> Pod/PodGroup)
        const reached = walkDownstreamWorkloads([targetNodeId], new Set(['routes', 'broken']));
        // Owning controllers of reached pods (Pod/PodGroup -> ReplicaSet -> Deployment)
        const reachedPods = Array.from(reached).filter((id) => id !== targetNodeId);
        const ownerQueue = [...reachedPods];
        const visitedOwners = new Set<string>(reachedPods);
        while (ownerQueue.length > 0) {
            const curr = ownerQueue.shift()!;
            for (const e of inEdges.get(curr) || []) {
                if ((e.relation || 'owns') !== 'owns') continue;
                markEdge(e);
                if (!visitedOwners.has(e.source)) {
                    visitedOwners.add(e.source);
                    markNode(e.source);
                    ownerQueue.push(e.source);
                }
            }
        }
    } else {
        // Workload / Pod / Controller / HPA
        const downstream = walkDownstreamWorkloads(
            [targetNodeId],
            new Set(['owns', 'scales', 'broken'])
        );
        // Upstream owners + Services/Ingresses exposing target or any owned pod
        walkUpstreamExposure(downstream);
    }

    // Count impacted nodes by kind (excluding synthetic traffic root nodes)
    const countsByKind: Record<string, number> = {};
    for (const id of impactedNodeIds) {
        const node = nodeById.get(id);
        if (!node) continue;
        if (node.resourceType === 'ExternalTraffic' || node.resourceType === 'InternalTraffic') {
            continue;
        }
        countsByKind[node.resourceType] = (countsByKind[node.resourceType] || 0) + 1;
    }

    const totalImpacted = Object.values(countsByKind).reduce((a, b) => a + b, 0);
    const breakdown = Object.entries(countsByKind)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([kind, count]) => `${count} ${kind}${count === 1 ? '' : 's'}`)
        .join(' · ');

    const summaryText =
        totalImpacted === 0
            ? 'No downstream or exposed resources impacted'
            : `Impacts ${totalImpacted} resource${totalImpacted === 1 ? '' : 's'}: ${breakdown}`;

    return {
        targetId: targetNodeId,
        impactedNodeIds,
        impactedEdgeIds,
        countsByKind,
        totalImpacted,
        summaryText,
    };
}

export interface BrokenLinkInput {
    allItems: any[];
    endpointsByName: Map<string, any>;
    existingNodeIds: Set<string>;
    podNodeIdResolver: (pod: any) => string;
}

/**
 * Inspects namespace resources to detect broken/missing references:
 * - Pod env/envFrom/volume references to missing ConfigMaps, Secrets, or PVCs
 * - Ingress backends pointing to missing Services or missing TLS Secrets
 * - Services whose selector matches 0 pods, have 0 ready endpoints, or have targetPort mismatches
 */
export function detectBrokenLinks(input: BrokenLinkInput): BrokenLinkFinding[] {
    const findings: BrokenLinkFinding[] = [];
    const seen = new Set<string>();

    const addFinding = (finding: BrokenLinkFinding) => {
        if (seen.has(finding.id)) return;
        seen.add(finding.id);
        findings.push(finding);
    };

    const pods = input.allItems.filter((item) => item?.kind?.toLowerCase() === 'pod');
    const services = input.allItems.filter((item) => item?.kind?.toLowerCase() === 'service');
    const ingresses = input.allItems.filter((item) => item?.kind?.toLowerCase() === 'ingress');

    // 1. Pod missing ConfigMap / Secret / PVC references
    for (const pod of pods) {
        const sourceId = input.podNodeIdResolver(pod);
        if (!input.existingNodeIds.has(sourceId)) continue;

        const containers: any[] = [
            ...(Array.isArray(pod?.spec?.initContainers) ? pod.spec.initContainers : []),
            ...(Array.isArray(pod?.spec?.containers) ? pod.spec.containers : []),
        ];

        for (const c of containers) {
            for (const src of Array.isArray(c?.envFrom) ? c.envFrom : []) {
                if (src?.configMapRef?.name && !src.configMapRef.optional) {
                    const targetId = `ConfigMap/${src.configMapRef.name}`;
                    if (!input.existingNodeIds.has(targetId)) {
                        addFinding({
                            id: `broken:${sourceId}->${targetId}`,
                            sourceId,
                            targetId,
                            targetKind: 'ConfigMap',
                            targetName: src.configMapRef.name,
                            label: 'Missing ConfigMap',
                            reason: `Referenced by envFrom in container "${c.name}"`,
                            severity: 'critical',
                            createMissingNode: true,
                        });
                    }
                }
                if (src?.secretRef?.name && !src.secretRef.optional) {
                    const targetId = `Secret/${src.secretRef.name}`;
                    if (!input.existingNodeIds.has(targetId)) {
                        addFinding({
                            id: `broken:${sourceId}->${targetId}`,
                            sourceId,
                            targetId,
                            targetKind: 'Secret',
                            targetName: src.secretRef.name,
                            label: 'Missing Secret',
                            reason: `Referenced by envFrom in container "${c.name}"`,
                            severity: 'critical',
                            createMissingNode: true,
                        });
                    }
                }
            }

            for (const e of Array.isArray(c?.env) ? c.env : []) {
                const cmRef = e?.valueFrom?.configMapKeyRef;
                if (cmRef?.name && !cmRef.optional) {
                    const targetId = `ConfigMap/${cmRef.name}`;
                    if (!input.existingNodeIds.has(targetId)) {
                        addFinding({
                            id: `broken:${sourceId}->${targetId}`,
                            sourceId,
                            targetId,
                            targetKind: 'ConfigMap',
                            targetName: cmRef.name,
                            label: 'Missing ConfigMap',
                            reason: `Referenced by env "${e.name}" (key: ${cmRef.key})`,
                            severity: 'critical',
                            createMissingNode: true,
                        });
                    }
                }
                const secRef = e?.valueFrom?.secretKeyRef;
                if (secRef?.name && !secRef.optional) {
                    const targetId = `Secret/${secRef.name}`;
                    if (!input.existingNodeIds.has(targetId)) {
                        addFinding({
                            id: `broken:${sourceId}->${targetId}`,
                            sourceId,
                            targetId,
                            targetKind: 'Secret',
                            targetName: secRef.name,
                            label: 'Missing Secret',
                            reason: `Referenced by env "${e.name}" (key: ${secRef.key})`,
                            severity: 'critical',
                            createMissingNode: true,
                        });
                    }
                }
            }
        }

        for (const vol of Array.isArray(pod?.spec?.volumes) ? pod.spec.volumes : []) {
            if (vol?.configMap?.name && !vol.configMap.optional) {
                const targetId = `ConfigMap/${vol.configMap.name}`;
                if (!input.existingNodeIds.has(targetId)) {
                    addFinding({
                        id: `broken:${sourceId}->${targetId}`,
                        sourceId,
                        targetId,
                        targetKind: 'ConfigMap',
                        targetName: vol.configMap.name,
                        label: 'Missing ConfigMap',
                        reason: `Mounted by volume "${vol.name}"`,
                        severity: 'critical',
                        createMissingNode: true,
                    });
                }
            }
            if (vol?.secret?.secretName && !vol.secret.optional) {
                const targetId = `Secret/${vol.secret.secretName}`;
                if (!input.existingNodeIds.has(targetId)) {
                    addFinding({
                        id: `broken:${sourceId}->${targetId}`,
                        sourceId,
                        targetId,
                        targetKind: 'Secret',
                        targetName: vol.secret.secretName,
                        label: 'Missing Secret',
                        reason: `Mounted by volume "${vol.name}"`,
                        severity: 'critical',
                        createMissingNode: true,
                    });
                }
            }
            if (vol?.persistentVolumeClaim?.claimName) {
                const targetId = `PersistentVolumeClaim/${vol.persistentVolumeClaim.claimName}`;
                if (!input.existingNodeIds.has(targetId)) {
                    addFinding({
                        id: `broken:${sourceId}->${targetId}`,
                        sourceId,
                        targetId,
                        targetKind: 'PersistentVolumeClaim',
                        targetName: vol.persistentVolumeClaim.claimName,
                        label: 'Missing PVC',
                        reason: `Mounted by volume "${vol.name}"`,
                        severity: 'critical',
                        createMissingNode: true,
                    });
                }
            }
        }
    }

    // 2. Ingress missing Service or missing TLS Secret
    for (const ing of ingresses) {
        const sourceId = `Ingress/${ing.metadata?.name}`;
        if (!input.existingNodeIds.has(sourceId)) continue;

        for (const rule of Array.isArray(ing?.spec?.rules) ? ing.spec.rules : []) {
            for (const p of Array.isArray(rule?.http?.paths) ? rule.http.paths : []) {
                const svcName = p?.backend?.service?.name;
                if (svcName) {
                    const targetId = `Service/${svcName}`;
                    if (!input.existingNodeIds.has(targetId)) {
                        addFinding({
                            id: `broken:${sourceId}->${targetId}`,
                            sourceId,
                            targetId,
                            targetKind: 'Service',
                            targetName: svcName,
                            label: 'Missing Service',
                            reason: `Ingress path "${p.path || '/'}" targets missing Service "${svcName}"`,
                            severity: 'critical',
                            createMissingNode: true,
                        });
                    }
                }
            }
        }

        for (const tls of Array.isArray(ing?.spec?.tls) ? ing.spec.tls : []) {
            if (tls?.secretName) {
                const targetId = `Secret/${tls.secretName}`;
                if (!input.existingNodeIds.has(targetId)) {
                    addFinding({
                        id: `broken:${sourceId}->${targetId}`,
                        sourceId,
                        targetId,
                        targetKind: 'Secret',
                        targetName: tls.secretName,
                        label: 'Missing TLS Secret',
                        reason: `Ingress TLS references missing Secret "${tls.secretName}"`,
                        severity: 'critical',
                        createMissingNode: true,
                    });
                }
            }
        }
    }

    // 3. Service selector mismatch, 0 ready endpoints, and targetPort mismatch
    for (const svc of services) {
        const svcName = svc?.metadata?.name;
        const sourceId = `Service/${svcName}`;
        if (!input.existingNodeIds.has(sourceId)) continue;

        const selector: Record<string, string> | undefined = svc?.spec?.selector;
        if (!selector || Object.keys(selector).length === 0) {
            continue;
        }

        const matchingPods = pods.filter((pod) => {
            const labels = pod?.metadata?.labels;
            if (!labels) return false;
            return Object.entries(selector).every(([k, v]) => labels[k] === v);
        });

        if (matchingPods.length === 0) {
            const selectorStr = Object.entries(selector)
                .map(([k, v]) => `${k}=${v}`)
                .join(',');
            const missingTargetId = `MissingEndpoints/${svcName}`;
            addFinding({
                id: `broken:${sourceId}->${missingTargetId}`,
                sourceId,
                targetId: missingTargetId,
                targetKind: 'Endpoints',
                targetName: '0 matching pods',
                label: '0 matching pods',
                reason: `Selector "${selectorStr}" matches 0 pods`,
                severity: 'critical',
                createMissingNode: true,
            });
            continue;
        }

        // Check Endpoints readiness
        const ep = input.endpointsByName.get(svcName);
        if (ep) {
            const subsets: any[] = Array.isArray(ep?.subsets) ? ep.subsets : [];
            const readyCount = subsets.reduce(
                (sum, s) => sum + (Array.isArray(s?.addresses) ? s.addresses.length : 0),
                0
            );
            if (readyCount === 0) {
                for (const pod of matchingPods) {
                    const targetId = input.podNodeIdResolver(pod);
                    if (!input.existingNodeIds.has(targetId)) continue;
                    addFinding({
                        id: `broken:${sourceId}->${targetId}:no-ready`,
                        sourceId,
                        targetId,
                        targetKind: 'Pod',
                        targetName: pod?.metadata?.name || '',
                        label: '0 ready endpoints',
                        reason: `Service "${svcName}" has 0 ready backend addresses`,
                        severity: 'critical',
                        createMissingNode: false,
                    });
                }
            }
        }

        // Check targetPort mismatch against declared containerPorts
        const svcPorts: any[] = Array.isArray(svc?.spec?.ports) ? svc.spec.ports : [];
        if (svcPorts.length > 0) {
            const declaredPorts = new Set<number>();
            const declaredNames = new Set<string>();
            for (const pod of matchingPods) {
                for (const c of Array.isArray(pod?.spec?.containers) ? pod.spec.containers : []) {
                    for (const cp of Array.isArray(c?.ports) ? c.ports : []) {
                        if (typeof cp?.containerPort === 'number') declaredPorts.add(cp.containerPort);
                        if (typeof cp?.name === 'string') declaredNames.add(cp.name);
                    }
                }
            }
            if (declaredPorts.size > 0 || declaredNames.size > 0) {
                for (const sp of svcPorts) {
                    const tp = sp?.targetPort ?? sp?.port;
                    const badNum = typeof tp === 'number' && !declaredPorts.has(tp);
                    const badName = typeof tp === 'string' && !declaredNames.has(tp);
                    if (badNum || badName) {
                        for (const pod of matchingPods) {
                            const targetId = input.podNodeIdResolver(pod);
                            if (!input.existingNodeIds.has(targetId)) continue;
                            addFinding({
                                id: `broken:${sourceId}->${targetId}:port-${tp}`,
                                sourceId,
                                targetId,
                                targetKind: 'Pod',
                                targetName: pod?.metadata?.name || '',
                                label: badName ? `Missing port "${tp}"` : `Undeclared port (:${tp})`,
                                reason: badName
                                    ? `Named targetPort "${tp}" is not defined on target container(s) and cannot be resolved`
                                    : `Numeric targetPort ${tp} is not listed in containerPorts (traffic may still work if the process listens on ${tp})`,
                                severity: badName ? 'critical' : 'warning',
                                createMissingNode: false,
                            });
                        }
                    }
                }
            }
        }
    }

    return findings;
}

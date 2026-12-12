import ELK from 'elkjs/lib/elk.bundled.js';
import type { Node, Edge } from '@vue-flow/core';
import { HelperUtils } from '@src/utils/helpers';

const elk = new ELK();

export function matchesCategory(type: string, category: string): boolean {
    const kind = type.toLowerCase();
    const workloadKinds = ['deployment', 'replicaset', 'statefulset', 'daemonset', 'pod', 'job', 'cronjob', 'podgroup'];
    const networkKinds = ['service', 'ingress', 'gateway', 'httproute', 'virtualservice', 'networkpolicy', 'endpoint', 'endpointslices'];
    const configKinds = ['configmap', 'secret', 'persistentvolumeclaim', 'persistentvolume', 'serviceaccount'];

    if (category === 'workloads') return workloadKinds.includes(kind);
    if (category === 'networking') return networkKinds.includes(kind);
    if (category === 'config') return configKinds.includes(kind);
    if (category === 'crds') return !workloadKinds.includes(kind) && !networkKinds.includes(kind) && !configKinds.includes(kind);
    return true;
}

export function getDescendantIds(
    nodeId: string,
    parentToChildren: Record<string, string[]>,
    visited = new Set<string>()
): Set<string> {
    const children = parentToChildren[nodeId] || [];
    children.forEach((childId) => {
        if (!visited.has(childId)) {
            visited.add(childId);
            getDescendantIds(childId, parentToChildren, visited);
        }
    });
    return visited;
}

export function getTransitiveAncestors(
    nodeId: string,
    childToParents: Record<string, string[]>,
    visited = new Set<string>()
): Set<string> {
    const parents = childToParents[nodeId] || [];
    parents.forEach((parentId) => {
        if (!visited.has(parentId)) {
            visited.add(parentId);
            getTransitiveAncestors(parentId, childToParents, visited);
        }
    });
    return visited;
}

export function getTransitiveDescendants(
    nodeId: string,
    parentToChildren: Record<string, string[]>,
    visited = new Set<string>()
): Set<string> {
    return getDescendantIds(nodeId, parentToChildren, visited);
}

export async function layoutGraphElements(
    nodesToLayout: Node[],
    edgesToLayout: Edge[],
    isLR: boolean
): Promise<{ nodes: Node[]; edges: Edge[] }> {
    const graph = {
        id: 'root',
        layoutOptions: {
            'elk.algorithm': 'layered',
            'elk.direction': isLR ? 'RIGHT' : 'DOWN',
            'elk.spacing.nodeNode': isLR ? '50' : '60',
            'elk.layered.spacing.nodeNodeBetweenLayers': isLR ? '90' : '80',
            'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
        },
        children: nodesToLayout.map((node) => {
            const isPodGroup = node.data.isPodGroup;
            const approxWidth = HelperUtils.approximateTextWidth(node.data.name || '', node.data.resourceType || '');
            const width = isPodGroup ? 240 : Math.max(210, approxWidth + 40);
            const height = isPodGroup ? 100 : 80;
            return {
                id: node.id,
                width,
                height,
            };
        }),
        edges: edgesToLayout.map((edge) => ({
            id: edge.id,
            sources: [edge.source],
            targets: [edge.target],
        })),
    };

    const { children } = await elk.layout(graph);

    return {
        nodes: nodesToLayout.map((node) => {
            const layoutNode = children?.find((n) => n.id === node.id);
            return {
                ...node,
                position: { x: layoutNode?.x || 0, y: layoutNode?.y || 0 },
            };
        }),
        edges: edgesToLayout,
    };
}

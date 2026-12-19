<template>
    <div class="graph-container">
        <GraphToolbar
            v-model:searchQuery="searchQuery"
            :view-mode="selectedViewMode"
            :health-filter="selectedHealthFilter"
            :category="selectedCategory"
            :category-options="categoryOptions"
            :layout-direction="selectedLayoutDirection"
            :is-group-pods="isGroupPods"
            :is-blast-mode="isBlastMode"
            :broken-link-count="brokenLinkCount"
            :warning-link-count="warningLinkCount"
            :show-broken-only="showBrokenOnly"
            @update:view-mode="setViewMode"
            @update:health-filter="setHealthFilter"
            @update:category="onCategoryChange"
            @toggle-layout="toggleLayoutDirection"
            @toggle-group-pods="toggleGroupPods"
            @toggle-expand-all="toggleExpandCollapseAll"
            @toggle-blast-mode="toggleBlastMode"
            @toggle-broken-only="toggleBrokenOnly"
            @fit-view="onFitView"
            @refresh="getGraphData"
        />

        <!-- Blast Radius Impact Banner -->
        <div v-if="blastResult" class="blast-indicator-bar">
            <span>
                <i class="pi pi-bolt me-1" />
                <strong>Blast Radius ({{ blastTargetLabel }})</strong> — {{ blastResult.summaryText }}
            </span>
            <Button label="Clear Blast Radius" size="small" text class="clear-blast-btn" @click="clearBlastRadius" />
        </div>

        <!-- Active Filter Notification Bar -->
        <div v-if="hiddenFilterCount > 0" class="filter-indicator-bar">
            <span>
                <i class="pi pi-filter me-1" />
                <strong>{{ hiddenFilterCount }}</strong> resource(s) hidden by active filters
            </span>
            <Button label="Reset Filters" size="small" text class="clear-filters-btn" @click="resetAllFilters" />
        </div>

        <!-- Main Graph Canvas Area -->
        <div class="graph-canvas-wrapper">
            <VueFlow
                id="main-resource-graph"
                :nodes="filteredNodes"
                :edges="displayedEdges"
                :fit-view-on-init="true"
                class="vue-flow-container"
            >
                <Controls position="top-left" />
                <template #node-custom="props">
                    <ResourceGraphNode
                        :id="props.id"
                        :data="props.data"
                        @toggle-collapse="onToggleCollapse"
                        @select-pod="onSelectPod"
                        @action="onNodeAction"
                    />
                </template>
            </VueFlow>

            <!-- Loading Spinner Overlay -->
            <div v-if="isLoading" class="graph-loading-overlay">
                <ProgressSpinner style="width: 50px; height: 50px" strokeWidth="4" fill="transparent" animationDuration=".8s" />
                <span class="loading-text">Loading cluster topology...</span>
            </div>

            <!-- Empty State Overlay -->
            <div v-if="!isLoading && nodes.length === 0" class="graph-empty-overlay">
                <i class="pi pi-sitemap empty-icon" />
                <h3 class="empty-title">No resources found</h3>
                <p class="empty-desc">
                    No Kubernetes resources matched the current filters in namespace <strong>{{ globalStore.namespace || 'default' }}</strong>
                </p>
                <Button label="Refresh Graph" icon="pi pi-refresh" size="small" @click="getGraphData" />
            </div>
        </div>

        <!-- Delete Resource Confirmation Dialog -->
        <Dialog
            v-model:visible="isDeleteDialogVisible"
            modal
            header="Delete Resource"
            :style="{ width: '420px' }"
        >
            <div class="delete-dialog-body">
                <i class="pi pi-exclamation-triangle delete-warn-icon" />
                <div>
                    <p class="delete-warn-text">
                        Are you sure you want to delete <strong>{{ deleteCandidate?.type }}/{{ deleteCandidate?.name }}</strong>?
                    </p>
                    <p class="delete-subtext text-muted">
                        Namespace: <strong>{{ globalStore.namespace }}</strong><br>
                        This action cannot be undone.
                    </p>
                </div>
            </div>
            <template #footer>
                <Button label="Cancel" text severity="secondary" @click="isDeleteDialogVisible = false" />
                <Button label="Delete" severity="danger" icon="pi pi-trash" @click="confirmDelete" />
            </template>
        </Dialog>

        <!-- Resource Details Drawer -->
        <ResourceDetailsDrawer
            v-model:visible="isDescribeVisible"
            v-model:activeTab="activeTab"
            :selected-node="selectedNode"
            :describe-output="describeOutput"
            :yaml-output="yamlOutput"
        />
    </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, computed, watch } from 'vue';
import { VueFlow, useVueFlow } from '@vue-flow/core';
import { Controls } from '@vue-flow/controls';
import { globalStore } from '../../store/store';
import { parseGraphData, type ParseGraphResult } from '../../utils/graph-parser';
import { computeBlastRadius, type BlastRadiusResult } from '@common/graphAnalysis';
import type { Node, Edge } from '@vue-flow/core';
import ResourceGraphNode from './ResourceGraphNode.vue';
import GraphToolbar, { type HealthFilter } from './GraphToolbar.vue';
import ResourceDetailsDrawer from './ResourceDetailsDrawer.vue';
import {
    getDescendantIds,
    getTransitiveAncestors,
    getTransitiveDescendants,
    layoutGraphElements,
    matchesCategory,
} from './useGraphLayout';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import ProgressSpinner from 'primevue/progressspinner';
import { useToast } from 'primevue/usetoast';

import '@vue-flow/controls/dist/style.css';
import { EDGE_STYLE } from './graphConstants';
import { HelperUtils } from '@src/utils/helpers';
import type { PodSummary, GraphViewMode, LayoutDirection } from '../../types/graph.type';
import { rpcCall } from '@src/services/rpcClient';

const toast = useToast();

const rawGraphResources = ref<Record<string, any>>({});
const allParsedNodes = ref<Node[]>([]);
const allParsedEdges = ref<Edge[]>([]);
const parentToChildrenMap = ref<Record<string, string[]>>({});
const childToParentsMap = ref<Record<string, string[]>>({});

const nodes = ref<Node[]>([]);
const displayedEdges = ref<Edge[]>([]);

const isLoading = ref(false);
const isDescribeVisible = ref(false);
const isDeleteDialogVisible = ref(false);
const deleteCandidate = ref<{ type: string; name: string } | null>(null);

const describeOutput = ref('');
const yamlOutput = ref('');
const searchQuery = ref('');
const selectedNode = ref<Node | null>(null);
const activeTab = ref('overview');

const isGroupPods = ref(true);
const selectedViewMode = ref<GraphViewMode>('workload');
const selectedLayoutDirection = ref<LayoutDirection>('TB');
const collapsedNodeIds = ref<Set<string>>(new Set());

const selectedHealthFilter = ref<HealthFilter>('all');
const selectedCategory = ref<string>('all');
const isBlastMode = ref(false);
const blastResult = ref<BlastRadiusResult | null>(null);
const brokenLinkCount = ref(0);
const warningLinkCount = ref(0);
const showBrokenOnly = ref(false);

const categoryOptions = [
    { label: 'All Kinds', value: 'all' },
    { label: 'Workloads', value: 'workloads' },
    { label: 'Networking', value: 'networking' },
    { label: 'Config & Storage', value: 'config' },
    { label: 'CRDs', value: 'crds' },
];

const { onPaneClick, onNodeClick, getConnectedEdges, fitView } = useVueFlow({ id: 'main-resource-graph' });

const blastTargetLabel = computed(() => {
    if (!blastResult.value) return '';
    const node = nodes.value.find((n) => n.id === blastResult.value?.targetId);
    if (!node) return blastResult.value.targetId;
    return `${node.data.resourceType}/${node.data.name}`;
});

const filteredNodes = computed(() => {
    const query = searchQuery.value.trim().toLowerCase();
    const blast = blastResult.value;

    return nodes.value.map((node) => {
        let opacity = 1;
        let blastRole: 'target' | 'impacted' | 'dimmed' | null = null;

        if (blast) {
            if (node.id === blast.targetId) {
                blastRole = 'target';
                opacity = 1;
            } else if (blast.impactedNodeIds.has(node.id)) {
                blastRole = 'impacted';
                opacity = 1;
            } else {
                blastRole = 'dimmed';
                opacity = 0.18;
            }
        }

        if (query) {
            const name = (node.data.name || '').toLowerCase();
            const type = (node.data.resourceType || '').toLowerCase();
            const isMatch = name.includes(query) || type.includes(query);
            if (!isMatch) {
                opacity = Math.min(opacity, 0.2);
            }
        }

        return {
            ...node,
            data: {
                ...node.data,
                blastRole,
            },
            style: { ...node.style, opacity },
        };
    });
});

const hiddenFilterCount = computed(() => {
    return Math.max(0, allParsedNodes.value.length - nodes.value.length);
});

const resetEdgeStyles = () => {
    displayedEdges.value = displayedEdges.value.map((edge) => ({
        ...edge,
        style: edge.data?.originalStyle || edge.style || { ...EDGE_STYLE.default },
    }));
};

const updateGraphLayout = async () => {
    const isLR = selectedLayoutDirection.value === 'LR';

    const hiddenCollapsedIds = new Set<string>();
    collapsedNodeIds.value.forEach((parentId) => {
        getDescendantIds(parentId, parentToChildrenMap.value).forEach((id) => hiddenCollapsedIds.add(id));
    });

    const brokenEndpointNodeIds = new Set<string>();
    if (showBrokenOnly.value) {
        allParsedEdges.value.forEach((e) => {
            if (e.data?.isBroken) {
                brokenEndpointNodeIds.add(e.source);
                brokenEndpointNodeIds.add(e.target);
            }
        });
    }

    const visibleNodes = allParsedNodes.value
        .filter((n) => {
            if (hiddenCollapsedIds.has(n.id)) return false;

            if (showBrokenOnly.value) {
                if (!brokenEndpointNodeIds.has(n.id) && !n.data.isMissing) return false;
            }

            if (selectedViewMode.value === 'workload') {
                if (selectedHealthFilter.value !== 'all') {
                    const health = n.data.health?.status || 'healthy';
                    if (health !== selectedHealthFilter.value) return false;
                }

                if (selectedCategory.value !== 'all') {
                    if (!matchesCategory(n.data.resourceType, selectedCategory.value)) return false;
                }
            }

            return true;
        })
        .map((n) => ({
            ...n,
            data: {
                ...n.data,
                layoutDirection: selectedLayoutDirection.value,
                viewMode: selectedViewMode.value,
                isCollapsed: collapsedNodeIds.value.has(n.id),
            },
        }));

    const visibleNodeIdSet = new Set(visibleNodes.map((n) => n.id));
    const visibleEdges = allParsedEdges.value.filter(
        (e) => visibleNodeIdSet.has(e.source) && visibleNodeIdSet.has(e.target)
    );

    const layouted = await layoutGraphElements(visibleNodes, visibleEdges, isLR);
    nodes.value = layouted.nodes;
    displayedEdges.value = layouted.edges.map((edge) => ({
        ...edge,
        style: edge.data?.originalStyle || edge.style || { ...EDGE_STYLE.default },
    }));
};

const processParsedGraph = async (parseResult: ParseGraphResult) => {
    allParsedNodes.value = parseResult.nodes;
    allParsedEdges.value = parseResult.edges;
    parentToChildrenMap.value = parseResult.parentToChildren;
    childToParentsMap.value = parseResult.childToParents;
    brokenLinkCount.value = parseResult.brokenLinkCount || 0;
    warningLinkCount.value = parseResult.warningLinkCount || 0;
    if (brokenLinkCount.value === 0 && warningLinkCount.value === 0) {
        showBrokenOnly.value = false;
    }
    blastResult.value = null;

    const validIds = new Set(parseResult.nodes.map((n) => n.id));
    const nextCollapsed = new Set<string>();
    collapsedNodeIds.value.forEach((id) => {
        if (validIds.has(id)) nextCollapsed.add(id);
    });
    collapsedNodeIds.value = nextCollapsed;

    await updateGraphLayout();
};

const getGraphData = async () => {
    isLoading.value = true;
    try {
        const resources = await rpcCall('kube.getGraphResources', {
            namespace: globalStore.namespace || 'default',
            context: globalStore.context || '',
        });
        rawGraphResources.value = resources;
        const parsed = parseGraphData(resources, {
            groupPods: isGroupPods.value,
            viewMode: selectedViewMode.value,
        });
        await processParsedGraph(parsed);
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to load graph resources',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        isLoading.value = false;
    }
};

const setViewMode = async (mode: GraphViewMode) => {
    selectedViewMode.value = mode;
    collapsedNodeIds.value.clear();
    if (rawGraphResources.value) {
        const parsed = parseGraphData(rawGraphResources.value, {
            groupPods: isGroupPods.value,
            viewMode: selectedViewMode.value,
        });
        await processParsedGraph(parsed);
        onFitView();
    }
};

const toggleLayoutDirection = async () => {
    selectedLayoutDirection.value = selectedLayoutDirection.value === 'TB' ? 'LR' : 'TB';
    await updateGraphLayout();
    onFitView();
};

const setHealthFilter = async (filter: HealthFilter) => {
    selectedHealthFilter.value = filter;
    await updateGraphLayout();
};

const onCategoryChange = async (cat: string) => {
    selectedCategory.value = cat;
    await updateGraphLayout();
};

const resetAllFilters = async () => {
    selectedHealthFilter.value = 'all';
    selectedCategory.value = 'all';
    showBrokenOnly.value = false;
    blastResult.value = null;
    collapsedNodeIds.value.clear();
    searchQuery.value = '';
    await updateGraphLayout();
    onFitView();
};

const clearBlastRadius = () => {
    blastResult.value = null;
    resetEdgeStyles();
};

const applyBlastRadiusForNode = (targetNodeId: string) => {
    const analysisNodes = nodes.value.map((n) => ({
        id: n.id,
        resourceType: String(n.data.resourceType || ''),
        name: String(n.data.name || ''),
        isMissing: Boolean(n.data.isMissing),
    }));
    const analysisEdges = displayedEdges.value.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        relation: e.data?.relation,
        isBroken: Boolean(e.data?.isBroken),
    }));

    const result = computeBlastRadius(targetNodeId, analysisNodes, analysisEdges);
    blastResult.value = result;

    displayedEdges.value = displayedEdges.value.map((edge) => {
        if (result.impactedEdgeIds.has(edge.id)) {
            const color = edge.data?.isBroken ? '#ef4444' : '#f59e0b';
            return {
                ...edge,
                animated: true,
                style: {
                    ...(edge.data?.originalStyle || {}),
                    stroke: color,
                    strokeWidth: 3.2,
                    opacity: 1,
                    filter: `drop-shadow(0 0 5px ${color}aa)`,
                },
            };
        }
        return {
            ...edge,
            style: { ...(edge.data?.originalStyle || {}), opacity: 0.12 },
        };
    });
};

const toggleBlastMode = () => {
    isBlastMode.value = !isBlastMode.value;
    if (!isBlastMode.value) {
        clearBlastRadius();
    } else if (selectedNode.value && nodes.value.some((n) => n.id === selectedNode.value?.id)) {
        applyBlastRadiusForNode(selectedNode.value.id);
    }
};

const toggleBrokenOnly = async () => {
    showBrokenOnly.value = !showBrokenOnly.value;
    blastResult.value = null;
    await updateGraphLayout();
    onFitView();
};

const toggleGroupPods = async () => {
    isGroupPods.value = !isGroupPods.value;
    collapsedNodeIds.value.clear();
    if (rawGraphResources.value) {
        const parsed = parseGraphData(rawGraphResources.value, {
            groupPods: isGroupPods.value,
            viewMode: selectedViewMode.value,
        });
        await processParsedGraph(parsed);
    }
};

const onToggleCollapse = async (nodeId: string) => {
    if (collapsedNodeIds.value.has(nodeId)) {
        collapsedNodeIds.value.delete(nodeId);
    } else {
        collapsedNodeIds.value.add(nodeId);
    }
    await updateGraphLayout();
};

const toggleExpandCollapseAll = async () => {
    if (collapsedNodeIds.value.size > 0) {
        collapsedNodeIds.value.clear();
    } else {
        Object.keys(parentToChildrenMap.value).forEach((parentId) => {
            if (parentToChildrenMap.value[parentId]?.length > 0) {
                collapsedNodeIds.value.add(parentId);
            }
        });
    }
    await updateGraphLayout();
};

const onFitView = () => {
    fitView({ padding: 0.2, duration: 400 });
};

const describeResource = async (resourceType: string, resourceName: string) => {
    describeOutput.value = 'Loading describe output...';
    try {
        const result = await rpcCall('kube.describeResource', {
            resourceType,
            name: resourceName,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
        });
        describeOutput.value = result || '';
    } catch (err) {
        describeOutput.value = err instanceof Error ? err.message : String(err);
    }
};

const getResourceYaml = async (resourceType: string, resourceName: string) => {
    yamlOutput.value = 'Loading YAML...';
    try {
        const result = await rpcCall('kube.getResource', {
            resourceType,
            name: resourceName,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
            output: 'yaml',
        });
        yamlOutput.value = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    } catch (err) {
        yamlOutput.value = err instanceof Error ? err.message : String(err);
    }
};

const onSelectPod = (pod: PodSummary) => {
    selectedNode.value = {
        id: `Pod/${pod.name}`,
        data: {
            resourceType: 'Pod',
            name: pod.name,
            status: pod.raw?.status,
            spec: pod.raw?.spec,
            metadata: pod.raw?.metadata,
            health: {
                status: pod.health,
                reason: pod.healthReason,
            },
            restarts: pod.restarts,
        },
        position: { x: 0, y: 0 },
    };
    activeTab.value = 'overview';
    isDescribeVisible.value = true;
    describeResource('Pod', pod.name);
};

const onNodeAction = async (action: { type: string; node: any; [key: string]: any }) => {
    const node = action.node;
    const type = node.resourceType;
    const name = node.name;
    const ns = globalStore.namespace ?? undefined;
    const ctx = globalStore.context ?? undefined;

    switch (action.type) {
        case 'blast-radius': {
            isBlastMode.value = true;
            if (action.id) {
                applyBlastRadiusForNode(action.id);
            }
            break;
        }
        case 'logs': {
            selectedNode.value = { id: `${type}/${name}`, data: node, position: { x: 0, y: 0 } };
            activeTab.value = 'logs';
            isDescribeVisible.value = true;
            break;
        }
        case 'terminal': {
            const baseCmd = HelperUtils.buildKubectlTerminalCommand(['exec', '-it', name]);
            await rpcCall('terminal.run', { command: `${baseCmd} -- sh -c "bash || sh"` });
            break;
        }
        case 'restart': {
            try {
                await rpcCall('kube.rolloutRestart', { resourceType: type, name, namespace: ns, context: ctx });
                toast.add({ severity: 'success', summary: 'Rollout restarted', detail: `${type}/${name} restarted`, life: 3000 });
                getGraphData();
            } catch (err) {
                toast.add({ severity: 'error', summary: 'Restart failed', detail: err instanceof Error ? err.message : String(err), life: 4000 });
            }
            break;
        }
        case 'scale-confirm': {
            const replicas = Number(action.replicas);
            try {
                await rpcCall('kube.scaleWorkload', { resourceType: type, name, replicas, namespace: ns, context: ctx });
                toast.add({ severity: 'success', summary: 'Workload scaled', detail: `${type}/${name} scaled to ${replicas} replica(s)`, life: 3000 });
                getGraphData();
            } catch (err) {
                toast.add({ severity: 'error', summary: 'Scale failed', detail: err instanceof Error ? err.message : String(err), life: 4000 });
            }
            break;
        }
        case 'portfwd-confirm': {
            const mapping = action.portMapping || '8080:80';
            const target = type.toLowerCase() === 'service' ? `svc/${name}` : name;
            const cmd = HelperUtils.buildKubectlTerminalCommand(['port-forward', target, mapping]);
            await rpcCall('terminal.run', { command: cmd });
            break;
        }
        case 'describe': {
            selectedNode.value = { id: `${type}/${name}`, data: node, position: { x: 0, y: 0 } };
            activeTab.value = 'describe';
            isDescribeVisible.value = true;
            describeResource(type, name);
            break;
        }
        case 'yaml': {
            selectedNode.value = { id: `${type}/${name}`, data: node, position: { x: 0, y: 0 } };
            activeTab.value = 'yaml';
            getResourceYaml(type, name);
            isDescribeVisible.value = true;
            break;
        }
        case 'delete': {
            deleteCandidate.value = { type, name };
            isDeleteDialogVisible.value = true;
            break;
        }
    }
};

const confirmDelete = async () => {
    if (!deleteCandidate.value) return;
    const { type, name } = deleteCandidate.value;
    isDeleteDialogVisible.value = false;
    deleteCandidate.value = null;
    try {
        await rpcCall('kube.deleteResource', {
            resourceType: type,
            name,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
        });
        toast.add({ severity: 'success', summary: 'Resource deleted', detail: `${type}/${name} deleted`, life: 3000 });
        getGraphData();
    } catch (err) {
        toast.add({ severity: 'error', summary: 'Delete failed', detail: err instanceof Error ? err.message : String(err), life: 4000 });
    }
};

onNodeClick((event) => {
    const node = event.node;
    if (!node || node.data.isExternalTraffic || node.data.isInternalTraffic) return;

    if (node.data.isMissing) {
        toast.add({
            severity: 'warn',
            summary: `Missing ${node.data.resourceType}: ${node.data.name}`,
            detail: node.data.missingReason || 'Referenced resource does not exist in this namespace.',
            life: 4000,
        });
        return;
    }

    if (isBlastMode.value) {
        selectedNode.value = node;
        applyBlastRadiusForNode(node.id);
        return;
    }

    if (node.data.isPodGroup) return;

    blastResult.value = null;
    selectedNode.value = node;
    activeTab.value = 'overview';
    isDescribeVisible.value = true;

    if (selectedViewMode.value === 'traffic') {
        const ancestors = getTransitiveAncestors(node.id, childToParentsMap.value);
        const descendants = getTransitiveDescendants(node.id, parentToChildrenMap.value);
        const pipelineNodes = new Set([node.id, ...ancestors, ...descendants]);

        displayedEdges.value = displayedEdges.value.map((edge) => {
            const isPipelineEdge = pipelineNodes.has(edge.source) && pipelineNodes.has(edge.target);
            if (isPipelineEdge) {
                const color = edge.data?.trafficColor || '#38bdf8';
                return {
                    ...edge,
                    style: {
                        ...(edge.data?.originalStyle || {}),
                        stroke: color,
                        strokeWidth: 3.5,
                        filter: 'drop-shadow(0 0 5px rgba(56, 189, 248, 0.7))',
                    },
                };
            }
            return {
                ...edge,
                style: { ...(edge.data?.originalStyle || {}), opacity: 0.15 },
            };
        });
    } else {
        const connectedEdges = getConnectedEdges(node.id);
        displayedEdges.value = displayedEdges.value.map((edge) => {
            const isConnected = connectedEdges.some((e) => e.id === edge.id);
            if (isConnected) {
                return {
                    ...edge,
                    style: { ...(edge.data?.originalStyle || {}), stroke: '#38bdf8', strokeWidth: 2.5 },
                };
            }
            return {
                ...edge,
                style: { ...(edge.data?.originalStyle || {}), opacity: 0.2 },
            };
        });
    }

    describeResource(node.data.resourceType, node.data.name);
});

watch(activeTab, (newTab) => {
    if (newTab === 'yaml' && selectedNode.value && !selectedNode.value.data.isExternalTraffic && !selectedNode.value.data.isInternalTraffic) {
        getResourceYaml(selectedNode.value.data.resourceType, selectedNode.value.data.name);
    }
    if (newTab === 'describe' && selectedNode.value && !selectedNode.value.data.isExternalTraffic && !selectedNode.value.data.isInternalTraffic) {
        describeResource(selectedNode.value.data.resourceType, selectedNode.value.data.name);
    }
});

onPaneClick(() => {
    blastResult.value = null;
    resetEdgeStyles();
});

const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    const tagName = target?.tagName?.toLowerCase();
    if (tagName === 'input' || tagName === 'textarea' || target?.closest('.ace_editor') || target?.isContentEditable) {
        return;
    }

    if (event.key === 'Escape') {
        isDescribeVisible.value = false;
        isDeleteDialogVisible.value = false;
        blastResult.value = null;
        resetEdgeStyles();
    } else if (event.key === 'b' || event.key === 'B') {
        event.preventDefault();
        toggleBlastMode();
    } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        onFitView();
    } else if (event.key === 'g' || event.key === 'G') {
        event.preventDefault();
        toggleGroupPods();
    } else if (event.key === 'h' || event.key === 'H') {
        event.preventDefault();
        toggleLayoutDirection();
    } else if (event.key === '1') {
        event.preventDefault();
        setViewMode('workload');
    } else if (event.key === '2') {
        event.preventDefault();
        setViewMode('traffic');
    }
};

onMounted(() => {
    window.addEventListener('keydown', onKeyDown);
    getGraphData();
});

onUnmounted(() => {
    window.removeEventListener('keydown', onKeyDown);
});
</script>

<style>
@import '@vue-flow/core/dist/style.css';
@import '@vue-flow/core/dist/theme-default.css';

.graph-container {
    height: 100vh;
    width: 100%;
    display: flex;
    flex-direction: column;
    background-color: var(--bg-color, #121212);
}

.blast-indicator-bar {
    background: rgba(245, 158, 11, 0.14);
    border-bottom: 1px solid rgba(245, 158, 11, 0.35);
    padding: 5px 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.85rem;
    color: #fde68a;
}

.clear-blast-btn {
    padding: 0 6px !important;
    font-size: 0.8rem !important;
    color: #fbbf24 !important;
}

.filter-indicator-bar {
    background: rgba(59, 130, 246, 0.12);
    border-bottom: 1px solid rgba(59, 130, 246, 0.25);
    padding: 4px 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.85rem;
    color: #93c5fd;
}

.clear-filters-btn {
    padding: 0 4px !important;
    font-size: 0.8rem !important;
    color: #60a5fa !important;
}

.vue-flow-container {
    flex-grow: 1;
    height: 100%;
    width: 100%;
}

.graph-canvas-wrapper {
    position: relative;
    flex-grow: 1;
    width: 100%;
    height: 100%;
    overflow: hidden;
}

.graph-loading-overlay {
    position: absolute;
    inset: 0;
    background: rgba(18, 18, 18, 0.7);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    z-index: 20;
    backdrop-filter: blur(2px);
}

.loading-text {
    font-size: 0.95rem;
    color: #94a3b8;
    font-weight: 500;
}

.graph-empty-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    z-index: 10;
    pointer-events: auto;
    color: #94a3b8;
    text-align: center;
    padding: 2rem;
}

.empty-icon {
    font-size: 3rem;
    color: #475569;
}

.empty-title {
    margin: 0;
    font-size: 1.25rem;
    color: #f1f5f9;
}

.empty-desc {
    margin: 0;
    font-size: 0.9rem;
    max-width: 400px;
}

.delete-dialog-body {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    padding: 0.5rem 0;
}

.delete-warn-icon {
    font-size: 2.2rem;
    color: #ef4444;
    flex-shrink: 0;
}

.delete-warn-text {
    margin: 0 0 0.5rem 0;
    font-size: 0.95rem;
    color: #f1f5f9;
}

.delete-subtext {
    margin: 0;
    font-size: 0.85rem;
    color: #94a3b8;
}

pre {
    margin: 0;
    white-space: pre-wrap;
    font-family: monospace;
}
</style>

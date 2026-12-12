<template>
    <div class="argo-graph-wrapper">
        <div class="argo-graph-toolbar">
            <IconField class="search-field">
                <InputIcon class="pi pi-search" />
                <InputText v-model="graphSearchQuery" placeholder="Search managed resources..." class="search-input" />
            </IconField>
            <Button icon="pi pi-arrows-alt" label="Fit View" size="small" severity="secondary" outlined @click="onFitGraphView" />
        </div>

        <div class="argo-vue-flow-container">
            <VueFlow
                id="argo-app-flow"
                :nodes="filteredGraphNodes"
                :edges="graphEdges"
                :fit-view-on-init="true"
                class="argo-flow"
            >
                <Controls position="top-left" />
                <template #node-custom="props">
                    <ResourceGraphNode
                        :id="props.id"
                        :data="props.data"
                        @action="onGraphNodeAction"
                    />
                </template>
            </VueFlow>
        </div>
    </div>

    <Drawer
        v-model:visible="isDrawerVisible"
        position="right"
        class="resource-details-drawer"
        :style="{ width: '50vw' }"
    >
        <template #header>
            <div class="drawer-header">
                <h3>{{ selectedGraphNode?.data?.name }}</h3>
                <span class="resource-type">{{ selectedGraphNode?.data?.resourceType }}</span>
            </div>
        </template>
        <Tabs v-model:value="drawerTab" class="details-tabs">
            <TabList>
                <Tab value="describe">Describe</Tab>
                <Tab value="yaml">YAML</Tab>
            </TabList>
            <TabPanels class="details-tab-panels">
                <TabPanel value="describe" class="details-tab-panel">
                    <div class="resource-details-content">
                        <v-ace-editor v-model:value="drawerDescribeOutput" readonly lang="text" theme="cloud_editor_dark" class="ace-editor-full" />
                    </div>
                </TabPanel>
                <TabPanel value="yaml" class="details-tab-panel">
                    <div class="resource-details-content">
                        <v-ace-editor v-model:value="drawerYamlOutput" readonly lang="yaml" theme="cloud_editor_dark" class="ace-editor-full" />
                    </div>
                </TabPanel>
            </TabPanels>
        </Tabs>
    </Drawer>
</template>

<script setup lang="ts">
import { computed, ref, watch, type PropType } from 'vue';
import { VueFlow, useVueFlow, type Node, type Edge } from '@vue-flow/core';
import { Controls } from '@vue-flow/controls';
import ELK from 'elkjs/lib/elk.bundled.js';
import Button from 'primevue/button';
import Drawer from 'primevue/drawer';
import Tabs from 'primevue/tabs';
import TabList from 'primevue/tablist';
import Tab from 'primevue/tab';
import TabPanels from 'primevue/tabpanels';
import TabPanel from 'primevue/tabpanel';
import IconField from 'primevue/iconfield';
import InputIcon from 'primevue/inputicon';
import InputText from 'primevue/inputtext';
import { useToast } from 'primevue/usetoast';
import { VAceEditor } from 'vue3-ace-editor';
import ResourceGraphNode from '../graph/ResourceGraphNode.vue';
import { parseArgoAppTree } from '../../utils/graph-parser';
import { HelperUtils } from '../../utils/helpers';
import { globalStore } from '../../store/store';
import { rpcCall } from '@src/services/rpcClient';
import type { ArgoApplication } from '@src/types/argoApp.type';

import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';

const props = defineProps({
    appDetails: {
        type: Object as PropType<ArgoApplication | null>,
        default: null,
    },
    active: {
        type: Boolean,
        default: false,
    },
});

const toast = useToast();
const graphNodes = ref<Node[]>([]);
const graphEdges = ref<Edge[]>([]);
const graphSearchQuery = ref('');
const selectedGraphNode = ref<Node | null>(null);
const isDrawerVisible = ref(false);
const drawerTab = ref('describe');
const drawerDescribeOutput = ref('');
const drawerYamlOutput = ref('');

const elk = new ELK();
const { fitView, onNodeClick } = useVueFlow({ id: 'argo-app-flow' });

const filteredGraphNodes = computed(() => {
    if (!graphSearchQuery.value) {
        return graphNodes.value.map((node) => ({
            ...node,
            style: { ...node.style, opacity: 1 },
        }));
    }
    const query = graphSearchQuery.value.toLowerCase();
    return graphNodes.value.map((node) => {
        const name = (node.data.name || '').toLowerCase();
        const type = (node.data.resourceType || '').toLowerCase();
        const isMatch = name.includes(query) || type.includes(query);
        return {
            ...node,
            style: { ...node.style, opacity: isMatch ? 1 : 0.2 },
        };
    });
});

const onFitGraphView = () => {
    fitView({ padding: 0.2, duration: 400 });
};

const renderArgoGraph = async () => {
    if (!props.appDetails) return;
    const parsed = parseArgoAppTree(props.appDetails);

    const graph = {
        id: 'argo-root',
        layoutOptions: {
            'elk.algorithm': 'layered',
            'elk.direction': 'DOWN',
            'elk.spacing.nodeNode': '60',
            'elk.layered.spacing.nodeNodeBetweenLayers': '80',
            'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
        },
        children: parsed.nodes.map((node) => ({
            id: node.id,
            width: 220,
            height: 80,
        })),
        edges: parsed.edges.map((edge) => ({
            id: edge.id,
            sources: [edge.source],
            targets: [edge.target],
        })),
    };

    const { children } = await elk.layout(graph);

    graphNodes.value = parsed.nodes.map((node) => {
        const layoutNode = children?.find((n) => n.id === node.id);
        return {
            ...node,
            position: { x: layoutNode?.x || 0, y: layoutNode?.y || 0 },
        };
    });
    graphEdges.value = parsed.edges;
};

watch(
    () => [props.appDetails, props.active],
    ([details, isActive]) => {
        if (details && isActive) {
            renderArgoGraph();
        } else if (details && graphNodes.value.length === 0) {
            renderArgoGraph();
        }
    },
    { immediate: true }
);

onNodeClick(async (event) => {
    const node = event.node;
    if (!node) return;

    selectedGraphNode.value = node;
    drawerTab.value = 'describe';
    isDrawerVisible.value = true;
    drawerDescribeOutput.value = 'Loading describe output...';

    const ns = node.data.metadata?.namespace || globalStore.namespace || undefined;
    const ctx = globalStore.context || undefined;

    try {
        drawerDescribeOutput.value = await rpcCall('kube.describeResource', {
            resourceType: node.data.resourceType,
            name: node.data.name,
            namespace: ns,
            context: ctx,
        });
    } catch (err) {
        drawerDescribeOutput.value = err instanceof Error ? err.message : String(err);
    }
});

watch(drawerTab, async (newTab) => {
    if (newTab === 'yaml' && selectedGraphNode.value) {
        const node = selectedGraphNode.value.data;
        const ns = node.metadata?.namespace || globalStore.namespace || undefined;
        const ctx = globalStore.context || undefined;

        drawerYamlOutput.value = 'Loading YAML...';
        try {
            const yaml = await rpcCall('kube.getResource', {
                resourceType: node.resourceType,
                name: node.name,
                namespace: ns,
                context: ctx,
                output: 'yaml',
            });
            drawerYamlOutput.value = typeof yaml === 'string' ? yaml : JSON.stringify(yaml, null, 2);
        } catch (err) {
            drawerYamlOutput.value = err instanceof Error ? err.message : String(err);
        }
    }
});

const onGraphNodeAction = async (action: { type: string; node: any; [key: string]: any }) => {
    const node = action.node;
    const type = node.resourceType;
    const name = node.name;
    const ns = node.metadata?.namespace || globalStore.namespace || undefined;
    const ctx = globalStore.context || undefined;

    if (action.type === 'logs') {
        const args = ['logs', `${type}/${name}`, '--all-containers=true', '--tail=100'];
        if (ns) args.push('-n', ns);
        if (ctx) args.push('--context', ctx);
        const cmd = HelperUtils.buildKubectlTerminalCommand(args, { namespaced: false });
        await rpcCall('terminal.run', { command: cmd });
    } else if (action.type === 'terminal') {
        const args = ['exec', '-it', name];
        if (ns) args.push('-n', ns);
        if (ctx) args.push('--context', ctx);
        const base = HelperUtils.buildKubectlTerminalCommand(args, { namespaced: false });
        await rpcCall('terminal.run', { command: `${base} -- sh -c "bash || sh"` });
    } else if (action.type === 'restart') {
        try {
            await rpcCall('kube.rolloutRestart', {
                resourceType: type,
                name,
                namespace: ns,
                context: ctx,
            });
            toast.add({
                severity: 'success',
                summary: 'Rollout restarted',
                detail: `${type}/${name} restarted`,
                life: 3000,
            });
        } catch (err) {
            toast.add({
                severity: 'error',
                summary: 'Restart failed',
                detail: err instanceof Error ? err.message : String(err),
                life: 4000,
            });
        }
    }
};
</script>

<style scoped>
.argo-graph-wrapper {
    height: 70vh;
    display: flex;
    flex-direction: column;
    background: var(--bg-color, #121212);
}

.argo-graph-toolbar {
    padding: 0.5rem 1rem;
    background: var(--surface-card, #1e1e1e);
    border-bottom: 1px solid var(--surface-border, #333);
    display: flex;
    justify-content: space-between;
    align-items: center;
}

.argo-vue-flow-container {
    flex-grow: 1;
    height: 100%;
}

.argo-flow {
    width: 100%;
    height: 100%;
}

.drawer-header {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
}

.drawer-header h3 {
    margin: 0;
    font-size: 1.25rem;
}

.resource-type {
    font-size: 0.875rem;
    color: #888;
    text-transform: uppercase;
}

.details-tabs {
    display: flex;
    flex-direction: column;
    flex-grow: 1;
    height: 100%;
    overflow: hidden;
}

.details-tab-panels {
    flex-grow: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 0;
}

.details-tab-panel {
    flex-grow: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    height: 100%;
}

.resource-details-content {
    flex-grow: 1;
    background: #1e1e1e;
    color: #e0e0e0;
    overflow: hidden;
    height: 100%;
}

.ace-editor-full {
    height: 100% !important;
    width: 100% !important;
}
</style>

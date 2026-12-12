<template>
    <Drawer
        :visible="visible"
        @update:visible="$emit('update:visible', $event)"
        position="right"
        class="resource-details-drawer"
        :style="{ width: '55vw' }"
    >
        <template #header>
            <div class="drawer-header">
                <h3>{{ selectedNode?.data?.name }}</h3>
                <span class="resource-type">{{ selectedNode?.data?.resourceType }}</span>
            </div>
        </template>
        <Tabs
            :value="activeTab"
            @update:value="$emit('update:activeTab', String($event))"
            class="details-tabs"
        >
            <TabList>
                <Tab value="overview">Overview</Tab>
                <Tab value="events">Events</Tab>
                <Tab value="logs" v-if="supportsLogs">Logs</Tab>
                <Tab value="describe">Describe</Tab>
                <Tab value="yaml">YAML</Tab>
            </TabList>
            <TabPanels class="details-tab-panels">
                <TabPanel value="overview" class="details-tab-panel">
                    <ResourceOverviewTab v-if="selectedNode" :node="selectedNode" />
                </TabPanel>

                <TabPanel value="events" class="details-tab-panel">
                    <div class="drawer-event-container" v-if="hasSelectedResource">
                        <EventList
                            :resource-kind="selectedNode?.data?.resourceType"
                            :resource-name="selectedNode?.data?.name"
                        />
                    </div>
                    <div v-else class="p-3 text-muted">No event query available.</div>
                </TabPanel>

                <TabPanel value="logs" class="details-tab-panel" v-if="supportsLogs">
                    <div class="drawer-logs-container" v-if="resourceLogTarget">
                        <LogViewer
                            :resource-type="resourceLogTarget.resourceType"
                            :resource-name="resourceLogTarget.resourceName"
                            :all-containers="resourceLogTarget.allContainers"
                            :tail-lines="resourceLogTarget.tailLines"
                        />
                    </div>
                </TabPanel>

                <TabPanel value="describe" class="details-tab-panel">
                    <div class="resource-details-content">
                        <v-ace-editor
                            :value="describeOutput"
                            readonly
                            lang="text"
                            theme="cloud_editor_dark"
                            class="ace-editor-full"
                        />
                    </div>
                </TabPanel>

                <TabPanel value="yaml" class="details-tab-panel">
                    <div class="resource-details-content">
                        <v-ace-editor
                            :value="yamlOutput"
                            readonly
                            lang="yaml"
                            theme="cloud_editor_dark"
                            class="ace-editor-full"
                        />
                    </div>
                </TabPanel>
            </TabPanels>
        </Tabs>
    </Drawer>
</template>

<script setup lang="ts">
import { computed, type PropType } from 'vue';
import type { Node } from '@vue-flow/core';
import Drawer from 'primevue/drawer';
import Tabs from 'primevue/tabs';
import TabList from 'primevue/tablist';
import Tab from 'primevue/tab';
import TabPanels from 'primevue/tabpanels';
import TabPanel from 'primevue/tabpanel';
import { VAceEditor } from 'vue3-ace-editor';
import ResourceOverviewTab from './ResourceOverviewTab.vue';
import EventList from '../common/EventList.vue';
import LogViewer from '../common/LogViewer.vue';

const props = defineProps({
    visible: { type: Boolean, required: true },
    selectedNode: { type: Object as PropType<Node | null>, default: null },
    activeTab: { type: String, required: true },
    describeOutput: { type: String, required: true },
    yamlOutput: { type: String, required: true },
});

defineEmits<{
    (e: 'update:visible', value: boolean): void;
    (e: 'update:activeTab', value: string): void;
}>();

const hasSelectedResource = computed(() => {
    return Boolean(
        props.selectedNode &&
        !props.selectedNode.data.isExternalTraffic &&
        !props.selectedNode.data.isInternalTraffic
    );
});

const supportsLogs = computed(() => {
    if (!hasSelectedResource.value || !props.selectedNode) return false;
    const type = (props.selectedNode.data.resourceType || '').toLowerCase();
    return type === 'pod' || ['deployment', 'statefulset', 'daemonset'].includes(type) || props.selectedNode.data.isPodGroup;
});

const resourceLogTarget = computed<{
    resourceType: string;
    resourceName: string;
    allContainers: boolean;
    tailLines?: number;
} | null>(() => {
    if (!hasSelectedResource.value || !props.selectedNode) return null;
    const node = props.selectedNode.data;
    const type = (node.resourceType || '').toLowerCase();
    const name = node.name;

    if (type === 'pod') {
        return { resourceType: 'pod', resourceName: name, allContainers: false };
    }
    if (node.isPodGroup && node.podGroup?.pods?.length > 0) {
        return { resourceType: 'pod', resourceName: node.podGroup.pods[0].name, allContainers: false };
    }
    return { resourceType: type, resourceName: name, allContainers: true, tailLines: 100 };
});
</script>

<style>
.resource-details-drawer .p-drawer-content {
    padding: 0 !important;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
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

.drawer-event-container,
.drawer-logs-container {
    padding: 1rem;
    height: 100%;
    overflow-y: auto;
}

.resource-details-content {
    flex-grow: 1;
    background: #1e1e1e;
    color: #e0e0e0;
    overflow: hidden;
    height: 100%;
    display: flex;
    flex-direction: column;
}

.ace-editor-full {
    height: 100% !important;
    width: 100% !important;
}
</style>

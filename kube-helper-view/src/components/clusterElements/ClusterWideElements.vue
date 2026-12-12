<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { globalStore } from '../../store/store';
import EventList from '../common/EventList.vue';
import DashboardTab from '../dashboard/DashboardTab.vue';
import ResourceTable from '../common/ResourceTable.vue';
import CrdExplorer from './CrdExplorer.vue';
import HelmReleases from '../helm/HelmReleases.vue';
import { RESOURCE_REGISTRY } from '@src/config/resourceRegistry';

const getDefaultTab = (): string =>
    document.body.getAttribute('data-default-tab') === 'ns' ? 'ns' : 'dashboard';

const route = useRoute();
const value = ref(typeof route.query.tab === 'string' && route.query.tab ? route.query.tab : getDefaultTab());
const isContext = ref(false);

watch(
    () => route.query.tab,
    (tab) => {
        if (typeof tab === 'string' && tab) {
            value.value = tab;
        } else {
            value.value = getDefaultTab();
        }
    }
);

onMounted(() => {
    const body = document.getElementsByTagName('body')[0];
    if (body) {
        const curcontext = body.getAttribute('data-context-name');
        if (curcontext) {
            globalStore.setContext(curcontext);
            globalStore.setNamespace(null);
            isContext.value = true;
        }
    }
});
</script>

<template>
    <div class="cluster-over-view" v-if="!isContext">
        <div>Unable to load cluster details</div>
    </div>
    <div class="cluster-over-view" v-if="isContext">
        <Tabs v-model:value="value" scrollable lazy>
            <TabList>
                <Tab value="dashboard">Dashboard</Tab>
                <Tab value="ns">Namespaces</Tab>
                <Tab value="nodes">Nodes</Tab>
                <Tab value="pods">Pods</Tab>
                <Tab value="pv">Persistent Vol</Tab>
                <Tab value="event">Events</Tab>
                <Tab value="cr">Cluster Roles</Tab>
                <Tab value="crb">Cluster Role Bindings</Tab>
                <Tab value="sc">Storage Classes</Tab>
                <Tab value="ic">Ingress Classes</Tab>
                <Tab value="helm">Helm</Tab>
                <Tab value="crds">CRDs</Tab>
            </TabList>
            <TabPanels>
                <TabPanel value="dashboard">
                    <DashboardTab />
                </TabPanel>
                <TabPanel value="ns">
                    <ResourceTable :config="RESOURCE_REGISTRY.namespaces" />
                </TabPanel>
                <TabPanel value="nodes">
                    <ResourceTable :config="RESOURCE_REGISTRY.nodes" />
                </TabPanel>
                <TabPanel value="pods">
                    <ResourceTable :config="RESOURCE_REGISTRY.pods" />
                </TabPanel>
                <TabPanel value="pv">
                    <ResourceTable :config="RESOURCE_REGISTRY.pv" />
                </TabPanel>
                <TabPanel value="cr">
                    <ResourceTable :config="RESOURCE_REGISTRY.clusterroles" />
                </TabPanel>
                <TabPanel value="crb">
                    <ResourceTable :config="RESOURCE_REGISTRY.clusterrolebindings" />
                </TabPanel>
                <TabPanel value="event">
                    <EventList />
                </TabPanel>
                <TabPanel value="sc">
                    <ResourceTable :config="RESOURCE_REGISTRY.sc" />
                </TabPanel>
                <TabPanel value="ic">
                    <ResourceTable :config="RESOURCE_REGISTRY.ingressclass" />
                </TabPanel>
                <TabPanel value="helm">
                    <HelmReleases />
                </TabPanel>
                <TabPanel value="crds">
                    <CrdExplorer />
                </TabPanel>
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped></style>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { globalStore } from '../../store/store';
import { useRoute } from 'vue-router';
import EventList from '../common/EventList.vue';
import ResourceGraph from '../graph/ResourceGraph.vue';
import ResourceTable from '../common/ResourceTable.vue';
import RunDebugPod from '../common/RunDebugPod.vue';
import CrdExplorer from './CrdExplorer.vue';
import HelmReleases from '../helm/HelmReleases.vue';
import { RESOURCE_REGISTRY } from '@src/config/resourceRegistry';

const route = useRoute();

const value = ref(typeof route.query.tab === 'string' && route.query.tab ? route.query.tab : 'pods');
const isNamespace = ref(false);

watch(
    () => route.query.tab,
    (tab) => {
        if (typeof tab === 'string' && tab) {
            value.value = tab;
        }
    }
);

watch(
    () => route.params.namespace,
    (ns) => {
        if (typeof ns === 'string' && ns) {
            isNamespace.value = true;
            globalStore.setNamespace(ns);
        }
    }
);

onMounted(() => {
    const name = route.params.namespace;
    if (name !== null && typeof name === 'string') {
        isNamespace.value = true;
        globalStore.setNamespace(name);
    }
});
</script>

<template>
    <div class="ns-over-view" v-if="!isNamespace">
        <div>Unable to load namespace details</div>
    </div>
    <div class="ns-over-view" v-if="isNamespace">
        <Tabs v-model:value="value" scrollable lazy>
            <TabList>
                <Tab value="graph">Graph</Tab>
                <Tab value="pods">Pods</Tab>
                <Tab value="svcs">Services</Tab>
                <Tab value="replicasets">Replica Sets</Tab>
                <Tab value="deployments">Deployments</Tab>
                <Tab value="statefulsets">StatefulSets</Tab>
                <Tab value="daemonsets">DaemonSets</Tab>
                <Tab value="jobs">Jobs</Tab>
                <Tab value="cronjobs">CronJobs</Tab>
                <Tab value="confmaps">Config Map</Tab>
                <Tab value="secrets">Secrets</Tab>
                <Tab value="pvc">PVC</Tab>
                <Tab value="ingress">Ingress</Tab>
                <Tab value="endpoints">Endpoints</Tab>
                <Tab value="hpa">HPA</Tab>
                <Tab value="netpol">Network Policies</Tab>
                <Tab value="pdb">PDB</Tab>
                <Tab value="events">Events</Tab>
                <Tab value="roles">Roles</Tab>
                <Tab value="rolebinding">Role Binding</Tab>
                <Tab value="sa">Service Account</Tab>
                <Tab value="helm">Helm</Tab>
                <Tab value="crds">CRDs</Tab>
            </TabList>
            <TabPanels>
                <TabPanel value="graph">
                    <ResourceGraph :active="true" />
                </TabPanel>
                <TabPanel value="pods">
                    <ResourceTable :config="RESOURCE_REGISTRY.pods">
                        <template #toolbar-extra>
                            <RunDebugPod />
                        </template>
                    </ResourceTable>
                </TabPanel>
                <TabPanel value="svcs">
                    <ResourceTable :config="RESOURCE_REGISTRY.services" />
                </TabPanel>
                <TabPanel value="deployments">
                    <ResourceTable :config="RESOURCE_REGISTRY.deployments" />
                </TabPanel>
                <TabPanel value="replicasets">
                    <ResourceTable :config="RESOURCE_REGISTRY.replicasets" />
                </TabPanel>
                <TabPanel value="statefulsets">
                    <ResourceTable :config="RESOURCE_REGISTRY.statefulsets" />
                </TabPanel>
                <TabPanel value="daemonsets">
                    <ResourceTable :config="RESOURCE_REGISTRY.daemonsets" />
                </TabPanel>
                <TabPanel value="jobs">
                    <ResourceTable :config="RESOURCE_REGISTRY.jobs" />
                </TabPanel>
                <TabPanel value="cronjobs">
                    <ResourceTable :config="RESOURCE_REGISTRY.cronjobs" />
                </TabPanel>
                <TabPanel value="confmaps">
                    <ResourceTable :config="RESOURCE_REGISTRY.configmaps" />
                </TabPanel>
                <TabPanel value="secrets">
                    <ResourceTable :config="RESOURCE_REGISTRY.secrets" />
                </TabPanel>
                <TabPanel value="pvc">
                    <ResourceTable :config="RESOURCE_REGISTRY.pvc" />
                </TabPanel>
                <TabPanel value="ingress">
                    <ResourceTable :config="RESOURCE_REGISTRY.ingress" />
                </TabPanel>
                <TabPanel value="endpoints">
                    <ResourceTable :config="RESOURCE_REGISTRY.endpoints" />
                </TabPanel>
                <TabPanel value="hpa">
                    <ResourceTable :config="RESOURCE_REGISTRY.hpa" />
                </TabPanel>
                <TabPanel value="netpol">
                    <ResourceTable :config="RESOURCE_REGISTRY.networkpolicies" />
                </TabPanel>
                <TabPanel value="pdb">
                    <ResourceTable :config="RESOURCE_REGISTRY.pdb" />
                </TabPanel>
                <TabPanel value="events">
                    <EventList />
                </TabPanel>
                <TabPanel value="roles">
                    <ResourceTable :config="RESOURCE_REGISTRY.roles" />
                </TabPanel>
                <TabPanel value="rolebinding">
                    <ResourceTable :config="RESOURCE_REGISTRY.rolebindings" />
                </TabPanel>
                <TabPanel value="sa">
                    <ResourceTable :config="RESOURCE_REGISTRY.serviceaccounts" />
                </TabPanel>
                <TabPanel value="helm">
                    <HelmReleases />
                </TabPanel>
                <TabPanel value="crds">
                    <CrdExplorer :namespaced-only="true" />
                </TabPanel>
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped></style>

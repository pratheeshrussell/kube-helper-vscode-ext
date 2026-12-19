<template>
    <div class="generic-resource-view" v-if="!isValid">
        <div>Unable to load resource details</div>
    </div>
    <div class="generic-resource-view" v-else>
        <div class="d-flex flex-row-reverse p-2 resource-options">
            <DiagnoseResource
                :resourceType="resourceType"
                :resourceName="resourceName"
                :displayKind="displayKind"
                :namespaced="isNamespaced"
            />
            <EditResource
                :resourceType="resourceType"
                :resourceName="resourceName"
                :namespaced="isNamespaced"
                :buttonText="`Edit ${displayKind}`"
            />
            <DeleteResource
                :resourceType="resourceType"
                :resourceName="resourceName"
                :namespaced="isNamespaced"
                @deleted="router.back()"
            />
        </div>
        <Tabs v-model:value="activeTab" scrollable>
            <TabList>
                <Tab value="describe">Describe</Tab>
                <Tab v-if="supportsLogs" value="logs">Logs</Tab>
                <Tab value="events">Events</Tab>
            </TabList>
            <TabPanels>
                <TabPanel value="describe">
                    <DescribeViewer
                        :resourceType="resourceType"
                        :resourceName="resourceName"
                        :namespaced="isNamespaced"
                    />
                </TabPanel>
                <TabPanel v-if="supportsLogs" value="logs">
                    <LogViewer
                        :resourceType="resourceType"
                        :resourceName="resourceName"
                        :allContainers="true"
                        :tailLines="100"
                    />
                </TabPanel>
                <TabPanel value="events">
                    <EventList :resourceKind="eventKind" :resourceName="resourceName" />
                </TabPanel>
            </TabPanels>
        </Tabs>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';
import LogViewer from '../common/LogViewer.vue';
import EventList from '../common/EventList.vue';
import EditResource from '../common/EditResource.vue';
import DeleteResource from '../common/DeleteResource.vue';
import DiagnoseResource from '../common/DiagnoseResource.vue';

const route = useRoute();
const router = useRouter();
const activeTab = ref('describe');

const KIND_MAP: Record<string, string> = {
    statefulsets: 'StatefulSet',
    statefulset: 'StatefulSet',
    daemonsets: 'DaemonSet',
    daemonset: 'DaemonSet',
    jobs: 'Job',
    job: 'Job',
    cronjobs: 'CronJob',
    cronjob: 'CronJob',
    hpa: 'HorizontalPodAutoscaler',
    horizontalpodautoscalers: 'HorizontalPodAutoscaler',
    networkpolicies: 'NetworkPolicy',
    networkpolicy: 'NetworkPolicy',
    pdb: 'PodDisruptionBudget',
    poddisruptionbudgets: 'PodDisruptionBudget',
};

const resourceType = computed(() =>
    typeof route.params.kind === 'string' ? route.params.kind : ''
);
const resourceName = computed(() =>
    typeof route.params.name === 'string' ? route.params.name : ''
);
const isNamespaced = computed(() => route.query.namespaced !== 'false');
const isValid = computed(() => resourceType.value.length > 0 && resourceName.value.length > 0);

const displayKind = computed(() => {
    if (typeof route.query.displayKind === 'string' && route.query.displayKind.length > 0) {
        return route.query.displayKind;
    }
    return KIND_MAP[resourceType.value.toLowerCase()] || resourceType.value;
});

const eventKind = computed(() => displayKind.value);

const supportsLogs = computed(() => {
    const lower = resourceType.value.toLowerCase();
    return ['statefulset', 'statefulsets', 'daemonset', 'daemonsets', 'job', 'jobs'].includes(lower);
});
</script>

<style scoped>
.resource-options {
    background-color: var(--p-surface-900);
}
</style>

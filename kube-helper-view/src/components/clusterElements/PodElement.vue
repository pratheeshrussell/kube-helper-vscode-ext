<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ContainerList from './elementList/ContainerList.vue';
import PodEnvInspector from './elementList/PodEnvInspector.vue';
import LogViewer from '../common/LogViewer.vue';
import DescribeViewer from '../common/DescribeViewer.vue';
import RunExec from '../common/RunExec.vue';
import PodDebugDialog from '../common/PodDebugDialog.vue';
import PortForward from '../common/PortForward.vue';
import DeleteResource from '../common/DeleteResource.vue';
import EditResource from '../common/EditResource.vue';
import EventList from '../common/EventList.vue';
import DiagnoseResource from '../common/DiagnoseResource.vue';

const route = useRoute();
const router = useRouter();

const podName = ref('');
const value = ref(typeof route.query.tab === 'string' && route.query.tab ? route.query.tab : '0');
const isPodName = ref(false);

watch(
    () => route.query.tab,
    (tab) => {
        if (typeof tab === 'string' && tab) {
            value.value = tab;
        }
    }
);

onMounted(() => {
    const name = route.params.podname;

    if (name !== null && typeof name === 'string') {
        podName.value = name;
        isPodName.value = true;
    }
});

const handlePodDelete = () => {
    router.back();
};
</script>

<template>
    <div class="pod-over-view" v-if="!isPodName">
        <div>Unable to load pod details</div>
    </div>
    <div class="pod-over-view" v-if="isPodName">
        <div class="d-flex flex-row-reverse p-2 pod-options">
            <DiagnoseResource resourceType="pod" :resourceName="podName" displayKind="Pod" />
            <PodDebugDialog :podName="podName" />
            <RunExec :podName="podName" />
            <PortForward :target="podName" />
            <DeleteResource resourceType="pod" :resourceName="podName" @deleted="handlePodDelete" />
            <EditResource resourceType="pod" :resourceName="podName" buttonText="Edit Pod" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Containers</Tab>
                <Tab value="1">Logs</Tab>
                <Tab value="env">Env</Tab>
                <Tab value="2">Describe</Tab>
                <Tab value="events">Events</Tab>
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <ContainerList />
                </TabPanel>
                <TabPanel value="1">
                    <LogViewer resourceType="pod" :resourceName="podName" :allowPrevious="true" />
                </TabPanel>
                <TabPanel value="env">
                    <PodEnvInspector :podName="podName" />
                </TabPanel>
                <TabPanel value="2">
                    <DescribeViewer resourceType="pod" :resourceName="podName" />
                </TabPanel>
                <TabPanel value="events">
                    <EventList resourceKind="Pod" :resourceName="podName" />
                </TabPanel>
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.pod-options{
   background-color: var(--p-surface-900);
}
</style>
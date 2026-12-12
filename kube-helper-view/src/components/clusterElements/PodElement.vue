<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ContainerList from './elementList/ContainerList.vue';
import LogViewer from '../common/LogViewer.vue';
import DescribeViewer from '../common/DescribeViewer.vue';
import RunExec from '../common/RunExec.vue';
import PortForward from '../common/PortForward.vue';
import DeleteResource from '../common/DeleteResource.vue';
import EditResource from '../common/EditResource.vue';
import EventList from '../common/EventList.vue';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';
import { useToast } from 'primevue/usetoast';

const route = useRoute();
const router = useRouter();
const toast = useToast();
const diagnosing = ref(false);

const podName = ref('');
const value = ref('0');
const isPodName = ref(false);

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

const diagnosePod = async () => {
    diagnosing.value = true;
    try {
        await rpcCall('ui.diagnoseResource', {
            resourceType: 'pod',
            name: podName.value,
            displayKind: 'Pod',
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Diagnose failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        diagnosing.value = false;
    }
};
</script>

<template>
    <div class="pod-over-view" v-if="!isPodName">
        <div>Unable to load pod details</div>
    </div>
    <div class="pod-over-view" v-if="isPodName">
        <div class="d-flex flex-row-reverse p-2 pod-options">
            <Button
                label="Diagnose"
                icon="pi pi-wrench"
                severity="info"
                size="small"
                class="mx-2"
                :loading="diagnosing"
                @click="diagnosePod"
            />
            <RunExec :podName="podName" />
            <PortForward :target="podName" />
            <DeleteResource resourceType="pod" :resourceName="podName" @deleted="handlePodDelete" />
            <EditResource resourceType="pod" :resourceName="podName" buttonText="Edit Pod" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Containers</Tab>
                <Tab value="1">Logs</Tab>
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
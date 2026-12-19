<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import LogViewer from '../common/LogViewer.vue';
import RunExec from '../common/RunExec.vue';
import PodDebugDialog from '../common/PodDebugDialog.vue';

const route = useRoute();

const podName = ref('');
const containerName = ref('');

const value = ref('0');
const isContainerName = ref(false);

onMounted(() => {
    const podname = route.params.podname;
    const containername = route.params.container;

    if (
        podname !== null &&
        containername !== null &&
        typeof podname === 'string' &&
        typeof containername === 'string'
    ) {
        podName.value = podname;
        containerName.value = containername;
        isContainerName.value = true;
    }
});
</script>

<template>
    <div class="container-over-view" v-if="!isContainerName">
        <div>Unable to load container details</div>
    </div>
    <div class="container-over-view" v-if="isContainerName">
        <div class="d-flex flex-row-reverse p-2 container-options">
            <PodDebugDialog :podName="podName" :container="containerName" />
            <RunExec :podName="podName" :container="containerName" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Logs</Tab>
                
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <LogViewer resourceType="pod" :resourceName="podName" :container="containerName" :allowPrevious="true" />
                </TabPanel>
                
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.container-options{
    background-color: var(--p-surface-900);
}

</style>
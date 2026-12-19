<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';
import PortForward from '../common/PortForward.vue';
import EditResource from '../common/EditResource.vue';
import DiagnoseResource from '../common/DiagnoseResource.vue';
import ConnectivityDebugger from '../common/ConnectivityDebugger.vue';

const route = useRoute();

const svcName = ref('');

const value = ref('0');
const isSvcName = ref(false);

onMounted(() => {
    const svcname = route.params.svcname;

    if (svcname !== null && typeof svcname === 'string') {
        svcName.value = svcname;
        isSvcName.value = true;
    }
});
</script>

<template>
    <div class="svc-over-view" v-if="!isSvcName">
        <div>Unable to load service details</div>
    </div>
    <div class="svc-over-view" v-if="isSvcName">
        <div class="d-flex flex-row-reverse p-2 svc-options">
            <DiagnoseResource resourceType="service" :resourceName="svcName" displayKind="Service" />
            <PortForward :target="`svc/${svcName}`" />
            <EditResource resourceType="service" :resourceName="svcName" buttonText="Edit Service" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Describe</Tab>
                <Tab value="connectivity">Connectivity</Tab>
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <DescribeViewer resourceType="svc" :resourceName="svcName" />
                </TabPanel>
                <TabPanel value="connectivity">
                    <ConnectivityDebugger targetKind="Service" :resourceName="svcName" />
                </TabPanel>
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.svc-options{
    background-color: var(--p-surface-900);
}

</style>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';
import EditResource from '../common/EditResource.vue';
import ConnectivityDebugger from '../common/ConnectivityDebugger.vue';

const route = useRoute();

const ingressName = ref('');

const value = ref('0');
const isIngressName = ref(false);

onMounted(() => {
    const ingressname = route.params.ingressname;

    if (ingressname !== null && typeof ingressname === 'string') {
        ingressName.value = ingressname;
        isIngressName.value = true;
    }
});
</script>

<template>
    <div class="ing-over-view" v-if="!isIngressName">
        <div>Unable to load ingress details</div>
    </div>
    <div class="ing-over-view" v-if="isIngressName">
        <div class="d-flex flex-row-reverse p-2 ingress-options">
            <EditResource resourceType="ingress" :resourceName="ingressName" buttonText="Edit Ingress" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Describe</Tab>
                <Tab value="connectivity">Connectivity</Tab>
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <DescribeViewer resourceType="ingress" :resourceName="ingressName" />
                </TabPanel>
                <TabPanel value="connectivity">
                    <ConnectivityDebugger targetKind="Ingress" :resourceName="ingressName" />
                </TabPanel>
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.ingress-options{
    background-color: var(--p-surface-900);
}

</style>
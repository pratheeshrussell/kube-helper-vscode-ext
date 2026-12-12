<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';
import ConfigMapData from './elementList/ConfigMapData.vue';
import EditResource from '../common/EditResource.vue';

const route = useRoute();

const cmName = ref('');

const value = ref('0');
const isCmName = ref(false);

onMounted(() => {
    const cmname = route.params.cmname;

    if (cmname !== null && typeof cmname === 'string') {
        cmName.value = cmname;
        isCmName.value = true;
    }
});
</script>

<template>
    <div class="svc-over-view" v-if="!isCmName">
        <div>Unable to load conf map details</div>
    </div>
    <div class="svc-over-view" v-if="isCmName">
        <div class="d-flex flex-row-reverse p-2 confmap-options">
            <EditResource resourceType="configmap" :resourceName="cmName" buttonText="Edit ConfigMap" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Data</Tab>
                <Tab value="1">Describe</Tab>
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <ConfigMapData />
                </TabPanel>
                <TabPanel value="1">
                    <DescribeViewer resourceType="configmap" :resourceName="cmName" />
                </TabPanel>
                
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.confmap-options{
    background-color: var(--p-surface-900);
}

</style>
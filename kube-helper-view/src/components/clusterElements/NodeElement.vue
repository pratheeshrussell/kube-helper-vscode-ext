<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';
import NodeDebugPod from '../common/NodeDebugPod.vue';

const route = useRoute();

const value = ref('0');

const nodeName = ref('');

const isNodeName = ref(false);

onMounted(() => {
    const nodename = route.params.nodename;
    if (nodename !== null && typeof nodename === 'string') {
        nodeName.value = nodename;
        isNodeName.value = true;
    }
});
</script>

<template>
    <div class="node-over-view" v-if="!isNodeName">
        <div>Unable to load node details</div>
    </div>
    
    <div class="node-over-view" v-if="isNodeName">
        <div class="d-flex flex-row-reverse p-2 node-options">
            <NodeDebugPod :nodeName="nodeName" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Describe</Tab>

            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <DescribeViewer resourceType="node" :resourceName="nodeName" :namespaced="false" />
                </TabPanel>

            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.node-options {
    background-color: var(--p-surface-900);
}
</style>
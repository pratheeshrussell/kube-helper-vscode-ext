<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';

const route = useRoute();

const crbName = ref('');

const value = ref('0');
const isCrbName = ref(false);

onMounted(() => {
    const crbname = route.params.crbname;

    if (crbname !== null && typeof crbname === 'string') {
        crbName.value = crbname;
        isCrbName.value = true;
    }
});
</script>

<template>
    <div class="crb-over-view" v-if="!isCrbName">
        <div>Unable to load cluster role bind details</div>
    </div>
    <div class="crb-over-view" v-if="isCrbName">
        <div class="d-flex flex-row-reverse p-2 secret-options">
        
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Describe</Tab>
                
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <DescribeViewer resourceType="clusterrolebinding" :resourceName="crbName" :namespaced="false" />
                </TabPanel>
                
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.crb-options{
    background-color: var(--p-surface-900);
}

</style>
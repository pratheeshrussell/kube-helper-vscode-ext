<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';

const route = useRoute();

const crName = ref('');

const value = ref('0');
const isCrName = ref(false);

onMounted(() => {
    const crname = route.params.crname;

    if (crname !== null && typeof crname === 'string') {
        crName.value = crname;
        isCrName.value = true;
    }
});
</script>

<template>
    <div class="cr-over-view" v-if="!isCrName">
        <div>Unable to load ingress details</div>
    </div>
    <div class="cr-over-view" v-if="isCrName">
        <div class="d-flex flex-row-reverse p-2 secret-options">
        
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Describe</Tab>
                
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <DescribeViewer resourceType="clusterrole" :resourceName="crName" :namespaced="false" />
                </TabPanel>
                
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.cr-options{
    background-color: var(--p-surface-900);
}

</style>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';
import EditResource from '../common/EditResource.vue';
import DeleteResource from '../common/DeleteResource.vue';
import LogViewer from '../common/LogViewer.vue';

const route = useRoute();
const router = useRouter();

const rsName = ref('');

const value = ref('0');
const isRsName = ref(false);

const handleRsDelete = () => {
    router.back();
};

onMounted(() => {
    const rsname = route.params.rsname;

    if (rsname !== null && typeof rsname === 'string') {
        rsName.value = rsname;
        isRsName.value = true;
    }
});
</script>

<template>
    <div class="rs-over-view" v-if="!isRsName">
        <div>Unable to load replicaset details</div>
    </div>
    <div class="rs-over-view" v-if="isRsName">
        <div class="d-flex flex-row-reverse p-2 rs-options">
            <EditResource resourceType="replicaset" :resourceName="rsName" buttonText="Edit rs" />
            <DeleteResource resourceType="replicaset" :resourceName="rsName" @deleted="handleRsDelete" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Logs</Tab>
                <Tab value="1">Describe</Tab>
                
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <LogViewer resourceType="rs" :resourceName="rsName" :allowPrevious="true" />
                </TabPanel>
                <TabPanel value="1">
                    <DescribeViewer resourceType="replicaset" :resourceName="rsName" />
                </TabPanel>
                
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.rs-options{
    background-color: var(--p-surface-900);
}

</style>
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';
import LogViewer from '../common/LogViewer.vue';
import EditResource from '../common/EditResource.vue';
import DeleteResource from '../common/DeleteResource.vue';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';
import { useToast } from 'primevue/usetoast';

const route = useRoute();
const router = useRouter();
const toast = useToast();
const diagnosing = ref(false);

const depName = ref('');

const value = ref('0');
const isDepName = ref(false);

onMounted(() => {
    const depname = route.params.depname;

    if (depname !== null && typeof depname === 'string') {
        depName.value = depname;
        isDepName.value = true;
    }
});

const handleDepDelete = () => {
    router.back();
};

const diagnoseDeployment = async () => {
    diagnosing.value = true;
    try {
        await rpcCall('ui.diagnoseResource', {
            resourceType: 'deployment',
            name: depName.value,
            displayKind: 'Deployment',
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
    <div class="dep-over-view" v-if="!isDepName">
        <div>Unable to load deployment details</div>
    </div>
    <div class="dep-over-view" v-if="isDepName">
        <div class="d-flex flex-row-reverse p-2 dep-options">
            <Button
                label="Diagnose"
                icon="pi pi-wrench"
                severity="info"
                size="small"
                class="mx-2"
                :loading="diagnosing"
                @click="diagnoseDeployment"
            />
            <EditResource resourceType="deployment" :resourceName="depName" buttonText="Edit Depl" />
            <DeleteResource resourceType="deployment" :resourceName="depName" @deleted="handleDepDelete" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Logs</Tab>
                <Tab value="1">Describe</Tab>
                
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <LogViewer resourceType="deployment" :resourceName="depName" :allowPrevious="false" />
                </TabPanel>
                <TabPanel value="1">
                    <DescribeViewer resourceType="deployment" :resourceName="depName" />
                </TabPanel>
                
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.dep-options{
    background-color: var(--p-surface-900);
}

</style>
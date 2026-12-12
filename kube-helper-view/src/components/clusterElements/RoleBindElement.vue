<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';

const route = useRoute();

const rbName = ref('');

const value = ref('0');
const isRbName = ref(false);

onMounted(() => {
    const rbname = route.params.rolebindname;

    if (rbname !== null && typeof rbname === 'string') {
        rbName.value = rbname;
        isRbName.value = true;
    }
});
</script>

<template>
    <div class="rb-over-view" v-if="!isRbName">
        <div>Unable to load role bind details</div>
    </div>
    <div class="rb-over-view" v-if="isRbName">
        <div class="d-flex flex-row-reverse p-2 rb-options">
        
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Describe</Tab>
                
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <DescribeViewer resourceType="rolebindings" :resourceName="rbName" />
                </TabPanel>
                
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.rb-options{
    background-color: var(--p-surface-900);
}

</style>
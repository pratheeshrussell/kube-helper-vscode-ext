<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';

const route = useRoute();

const roleName = ref('');

const value = ref('0');
const isRoleName = ref(false);

onMounted(() => {
    const rolename = route.params.rolename;

    if (rolename !== null && typeof rolename === 'string') {
        roleName.value = rolename;
        isRoleName.value = true;
    }
});
</script>

<template>
    <div class="role-over-view" v-if="!isRoleName">
        <div>Unable to load role details</div>
    </div>
    <div class="role-over-view" v-if="isRoleName">
        <div class="d-flex flex-row-reverse p-2 role-options">
        
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Describe</Tab>
                
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <DescribeViewer resourceType="roles" :resourceName="roleName" />
                </TabPanel>
                
            </TabPanels>
        </Tabs>
    </div>
</template>

<style scoped>
.role-options{
    background-color: var(--p-surface-900);
}

</style>
<template>
    <DataTable v-model:expandedRows="expandedRows" :value="secretTableData" v-model:filters="filters" paginator
        :rows="5" dataKey="key" filterDisplay="row" :loading="loading">
        <template #header>
            <div class="d-flex justify-content-between">
                <IconField>
                    <InputIcon>
                        <i class="pi pi-search" />
                    </InputIcon>
                    <InputText v-model="filters['global'].value" placeholder="Global Search" />
                </IconField>

                <RefreshData :reloadFunction="getSecretData" />
            </div>
        </template>
        <template #empty> No data found. </template>
        <template #loading> Loading secret. Please wait. </template>
        <Column expander style="width: 5rem" />
        <Column field="key" header="Key" style="min-width: 12rem">
            <template #body="{ data }">
                {{ data.key }}
            </template>
        </Column>
        <Column field="value" header="Value" style="min-width: 12rem">
            <template #body="{ data }">
                {{ data.value.length > 10 ? data.value.slice(0, 7) : data.value }}{{ data.value.length > 10 ? '...' : ''
                }}
            </template>
        </Column>
        <template #expansion="slotProps">
            <div class="selectable">
                {{ (slotProps.data.decodedValue && slotProps.data.decodedValue != '') ? slotProps.data.decodedValue :
                    slotProps.data.value }}
            </div>
        </template>
    </DataTable>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { FilterMatchMode } from '@primevue/core/api';
import { useRoute } from 'vue-router';
import { useToast } from 'primevue/usetoast';
import type { SecretDataTableItem, SecretListType, SecretType } from '@src/types/secret.type';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

const route = useRoute();
const toast = useToast();

const secretName = ref('');
const secretListData = ref<SecretListType | null>(null);
const secretTableData = ref<SecretDataTableItem[]>([]);
const loading = ref(true);
const filters = ref({
    global: { value: null, matchMode: FilterMatchMode.CONTAINS },
    name: { value: null, matchMode: FilterMatchMode.STARTS_WITH },
});
const expandedRows = ref({});

const decodeBase64 = (datastr: string) => {
    try {
        return atob(datastr);
    } catch (_e) {
        return '';
    }
};

const getSecretData = async () => {
    loading.value = true;
    try {
        const configDetails = (await rpcCall('kube.getResource', {
            resourceType: 'secret',
            name: secretName.value,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined
        })) as SecretType;

        if (configDetails?.data && Object.keys(configDetails.data).length > 0) {
            const tData = Object.entries(configDetails.data).map(([key, value]) => ({
                key: key,
                value: value,
                decodedValue: decodeBase64(value)
            } as SecretDataTableItem));
            secretTableData.value = [...tData];
            secretListData.value = configDetails;
        } else {
            secretTableData.value = [];
            secretListData.value = null;
        }
    } catch (err) {
        secretTableData.value = [];
        secretListData.value = null;
        toast.add({
            severity: 'error',
            summary: 'Failed to load secret',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    } finally {
        loading.value = false;
    }
};

onMounted(() => {
    if (route.params.secretname !== null && typeof route.params.secretname === 'string') {
        secretName.value = route.params.secretname;
        getSecretData();
    }
});
</script>
<style scoped></style>
<template>
    <DataTable :value="eventTableData" v-model:filters="filters"
    paginator :rows="5" filterDisplay="row" :loading="loading">
    <template #header>
        <div class="d-flex justify-content-between">
            <IconField>
                <InputIcon>
                    <i class="pi pi-search" />
                </InputIcon>
                <InputText v-model="filters['global'].value" placeholder="Global Search" />
            </IconField>

            <RefreshData :reloadFunction="getEventList" />
        </div>
    </template>
    <template #empty> No events found. </template>
    <template #loading> Loading events. Please wait. </template>

    <Column v-if="!isNamespace" field="namespace" header="Namespace" style="min-width: 12rem">
        <template #body="{ data }">
            <Button :label="data.namespace" variant="link" @click="gotoNamespaceDetails(data.namespace)" />
        </template>
    </Column>
    <Column field="lastSeenTime" sortable header="Last seen" style="min-width: 12rem">
        <template #body="{ data }">
            {{ data.lastSeen }}
        </template>
    </Column>
    <Column field="type" header="Type" style="min-width: 12rem">
        <template #body="{ data }">
            {{ data.type }}
        </template>
    </Column>
    <Column field="reason" header="Reason" style="min-width: 12rem">
        <template #body="{ data }">
            {{ data.reason }}
        </template>
    </Column>
    <Column field="object" header="Object" style="min-width: 12rem">
        <template #body="{ data }">
            {{ data.object }}
        </template>
    </Column>
    <Column field="message" header="Message" style="min-width: 12rem">
        <template #body="{ data }">
            <span class="selectable">{{ data.message }}</span>
        </template>
    </Column>
    </DataTable>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { FilterMatchMode } from '@primevue/core/api';
import TimeAgo from 'javascript-time-ago';
import { globalStore } from '../../store/store';
import { useRouter } from 'vue-router';
import { useToast } from 'primevue/usetoast';
import type { EventListType, EventTableItem, EventType } from '@src/types/event.type';
import { rpcCall } from '@src/services/rpcClient';

const inputprops = defineProps({
    resourceKind: {
        type: String,
        default: undefined
    },
    resourceName: {
        type: String,
        default: undefined
    }
});

const toast = useToast();
const eventListData = ref<EventListType | null>(null);
const eventTableData = ref<EventTableItem[]>([]);
const loading = ref(true);
const filters = ref({
    global: { value: null, matchMode: FilterMatchMode.CONTAINS },
    name: { value: null, matchMode: FilterMatchMode.STARTS_WITH },
});
const isNamespace = ref(false);
const router = useRouter();

const getEventList = async () => {
    loading.value = true;
    try {
        const fieldSelector =
            inputprops.resourceKind && inputprops.resourceName
                ? `involvedObject.kind=${inputprops.resourceKind},involvedObject.name=${inputprops.resourceName}`
                : undefined;
        const configDetails = (await rpcCall('kube.listResources', {
            resourceType: 'events',
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
            fieldSelector
        })) as EventListType;

        if (configDetails?.items?.length > 0) {
            const timeAgo = new TimeAgo('en-US');
            const tData = configDetails.items.map((item: EventType) => {
                const timeStamp = item?.lastTimestamp || item?.eventTime || item?.firstTimestamp || new Date().toISOString();
                const lastSeenAge = timeAgo.format(new Date(timeStamp));

                return {
                    namespace: item.metadata?.namespace ?? 'default',
                    reason: item.reason || '-',
                    object: item.involvedObject ? `${item.involvedObject?.kind}/${item.involvedObject?.name}` : '-',
                    type: item.type || '-',
                    lastSeen: lastSeenAge,
                    lastTimestamp: timeStamp,
                    message: item.message || '-',
                    lastSeenTime: new Date(timeStamp)
                } as EventTableItem;
            });
            eventTableData.value = [...tData];
            eventListData.value = configDetails;
        } else {
            eventTableData.value = [];
            eventListData.value = null;
        }
    } catch (err) {
        eventTableData.value = [];
        eventListData.value = null;
        toast.add({
            severity: 'error',
            summary: 'Failed to load events',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    } finally {
        loading.value = false;
    }
};

const gotoNamespaceDetails = (name: string) => {
    router.push({ name: 'namespaceoverview', params: { namespace: name } });
};

watch(
    () => [inputprops.resourceKind, inputprops.resourceName],
    () => {
        getEventList();
    }
);

onMounted(() => {
    getEventList();
    if (globalStore.namespace !== null) {
        isNamespace.value = true;
    }
});
</script>
<style scoped>


</style>
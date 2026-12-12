<template>
    <div class="crd-explorer p-2">
        <div class="d-flex align-items-center gap-2 mb-3 flex-wrap">
            <Select
                v-model="selectedCrdName"
                :options="crdOptions"
                optionLabel="label"
                optionValue="fullName"
                filter
                placeholder="Select a Custom Resource Definition..."
                :loading="loadingCrds"
                class="crd-select"
            />
            <RefreshData :reloadFunction="fetchCrds" />
        </div>

        <div v-if="!selectedCrdConfig" class="text-muted p-3">
            <span v-if="loadingCrds">Loading Custom Resource Definitions...</span>
            <span v-else-if="crdOptions.length === 0">No Custom Resource Definitions found.</span>
            <span v-else>Select a CRD above to browse its instances.</span>
        </div>

        <ResourceTable v-else :config="selectedCrdConfig" />
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useToast } from 'primevue/usetoast';
import ResourceTable from '../common/ResourceTable.vue';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';
import type { K8sList, K8sResource } from '@src/types/k8s.type';
import type { ResourceTableConfig } from '@src/config/resourceRegistry';

interface CrdOption {
    fullName: string;
    label: string;
    kind: string;
    group: string;
    scope: 'Namespaced' | 'Cluster';
}

const props = defineProps({
    namespacedOnly: {
        type: Boolean,
        default: false,
    },
});

const toast = useToast();
const loadingCrds = ref(true);
const crdOptions = ref<CrdOption[]>([]);
const selectedCrdName = ref<string | null>(null);

const fetchCrds = async () => {
    loadingCrds.value = true;
    try {
        const res = (await rpcCall('kube.listResources', {
            resourceType: 'customresourcedefinitions',
            context: globalStore.context ?? undefined,
        })) as K8sList<K8sResource>;

        const options: CrdOption[] = (res?.items || [])
            .map((item) => {
                const fullName = item.metadata?.name || '';
                const kind = item.spec?.names?.kind || fullName;
                const group = item.spec?.group || '';
                const scope: 'Namespaced' | 'Cluster' =
                    item.spec?.scope === 'Cluster' ? 'Cluster' : 'Namespaced';
                return {
                    fullName,
                    kind,
                    group,
                    scope,
                    label: `${kind} (${group}) [${scope}]`,
                };
            })
            .filter((opt) => !props.namespacedOnly || opt.scope === 'Namespaced')
            .sort((a, b) => a.label.localeCompare(b.label));

        crdOptions.value = options;
    } catch (err) {
        crdOptions.value = [];
        toast.add({
            severity: 'error',
            summary: 'Failed to load CRDs',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        loadingCrds.value = false;
    }
};

const selectedCrd = computed(() =>
    crdOptions.value.find((opt) => opt.fullName === selectedCrdName.value) || null
);

const selectedCrdConfig = computed<ResourceTableConfig | null>(() => {
    const crd = selectedCrd.value;
    if (!crd) {
        return null;
    }
    const isNamespaced = crd.scope === 'Namespaced';
    return {
        key: `crd:${crd.fullName}`,
        resourceType: crd.fullName,
        label: crd.kind,
        namespaced: isNamespaced,
        rowsPerPage: 10,
        emptyMessage: `No ${crd.kind} resources found.`,
        loadingMessage: `Loading ${crd.kind} resources...`,
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '-',
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    if (isNamespaced && globalStore.namespace === null && row.namespace) {
                        globalStore.setNamespace(row.namespace);
                    }
                    router.push({
                        name: 'genericresourceoverview',
                        params: { kind: crd.fullName, name: row.name },
                        query: {
                            namespaced: isNamespaced ? 'true' : 'false',
                            displayKind: crd.kind,
                        },
                    });
                },
            },
            { field: 'age', header: 'Age' },
        ],
    };
});

onMounted(() => {
    fetchCrds();
});
</script>

<style scoped>
.crd-select {
    min-width: 22rem;
    max-width: 100%;
}
</style>

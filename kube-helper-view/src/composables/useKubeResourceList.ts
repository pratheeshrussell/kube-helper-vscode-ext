import { onMounted, ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { FilterMatchMode } from '@primevue/core/api';
import { useToast } from 'primevue/usetoast';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';
import { timeAgo } from '@src/utils/timeAgo';
import type { K8sList, K8sResource } from '@src/types/k8s.type';
import type { ResourceTableConfig } from '@src/config/resourceRegistry';

export function formatResourceAge(timestamp?: string): string {
    const ts = timestamp || new Date().toISOString();
    return timeAgo.format(new Date(ts));
}

export function useKubeResourceList<Row extends Record<string, any> = Record<string, any>>(
    configInput: MaybeRefOrGetter<ResourceTableConfig<Row>>
) {
    const toast = useToast();
    const loading = ref(true);
    const rawItems = ref<K8sResource[]>([]);
    const rows = ref<Row[]>([]);
    const filters = ref({
        global: { value: null as string | null, matchMode: FilterMatchMode.CONTAINS },
        name: { value: null as string | null, matchMode: FilterMatchMode.STARTS_WITH },
    });

    const refresh = async () => {
        const cfg = toValue(configInput);
        loading.value = true;
        try {
            const response = (await rpcCall('kube.listResources', {
                resourceType: cfg.resourceType,
                namespace: cfg.namespaced ? (globalStore.namespace ?? undefined) : undefined,
                context: globalStore.context ?? undefined,
            })) as K8sList<K8sResource>;

            const items = response?.items || [];
            rawItems.value = items;
            rows.value = items.map((item) => cfg.mapItem(item, formatResourceAge));
        } catch (err) {
            rawItems.value = [];
            rows.value = [];
            toast.add({
                severity: 'error',
                summary: `Failed to load ${cfg.label}`,
                detail: err instanceof Error ? err.message : String(err),
                life: 4000,
            });
        } finally {
            loading.value = false;
        }
    };

    watch(
        () => toValue(configInput).key,
        () => {
            refresh();
        }
    );

    onMounted(() => {
        refresh();
    });

    return {
        loading,
        rawItems,
        rows,
        filters,
        refresh,
    };
}

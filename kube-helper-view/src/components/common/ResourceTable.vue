<template>
    <DataTable
        :value="rows"
        v-model:filters="filters"
        paginator
        :rows="config.rowsPerPage ?? 10"
        :dataKey="config.dataKey ?? 'name'"
        filterDisplay="row"
        :loading="loading"
    >
        <template #header>
            <div class="d-flex justify-content-between">
                <IconField>
                    <InputIcon>
                        <i class="pi pi-search" />
                    </InputIcon>
                    <InputText v-model="filters['global'].value" placeholder="Global Search" />
                </IconField>

                <RefreshData :reloadFunction="refresh" />
            </div>
            <div v-if="$slots['toolbar-extra']" class="d-flex justify-content-end my-3">
                <slot name="toolbar-extra" />
            </div>
        </template>

        <template #empty>{{ config.emptyMessage }}</template>
        <template #loading>{{ config.loadingMessage }}</template>

        <Column
            v-if="config.namespaced && !isNamespace"
            field="namespace"
            header="Namespace"
            style="min-width: 12rem"
        >
            <template #body="{ data }">
                <Button
                    :label="data.namespace"
                    variant="link"
                    @click="gotoNamespaceDetails(data.namespace)"
                />
            </template>
        </Column>

        <Column
            v-for="col in config.columns"
            :key="col.field"
            :field="col.field"
            :header="col.header"
            :sortable="col.sortable"
            :style="{ minWidth: col.minWidth ?? '12rem' }"
        >
            <template #body="{ data }">
                <Button
                    v-if="col.type === 'link'"
                    :label="col.label ? col.label(data) : data[col.field]"
                    class="selectable"
                    variant="link"
                    @click="col.onClick?.(data, router)"
                />
                <template v-else-if="col.type === 'owner'">
                    <span
                        v-if="data[col.field] != null"
                        class="selectable"
                        v-tooltip="data[col.field].kind"
                    >
                        {{ data[col.field].name }}
                    </span>
                    <span v-else> - </span>
                </template>
                <Tag
                    v-else-if="col.type === 'tag'"
                    :value="col.label ? col.label(data) : data[col.field]"
                    :severity="col.severity ? col.severity(data) : 'info'"
                />
                <span
                    v-else-if="col.type === 'truncated'"
                    class="selectable"
                    :title="data[col.field]"
                >
                    {{ truncate(data[col.field], col.maxLength ?? 40) }}
                </span>
                <span v-else class="selectable">
                    {{ data[col.field] }}
                </span>
            </template>
        </Column>
    </DataTable>
</template>

<script setup lang="ts">
import { computed, type PropType } from 'vue';
import { useRouter } from 'vue-router';
import Tag from 'primevue/tag';
import { globalStore } from '@src/store/store';
import { useKubeResourceList } from '@src/composables/useKubeResourceList';
import type { ResourceTableConfig } from '@src/config/resourceRegistry';

const props = defineProps({
    config: {
        type: Object as PropType<ResourceTableConfig<any>>,
        required: true,
    },
});

const router = useRouter();
const isNamespace = computed(() => globalStore.namespace !== null);
const { loading, rows, filters, refresh } = useKubeResourceList(() => props.config);

const gotoNamespaceDetails = (name: string) => {
    router.push({ name: 'namespaceoverview', params: { namespace: name } });
};

const truncate = (str: string, len: number) => {
    if (!str) return '-';
    return str.length > len ? `${str.substring(0, len)}...` : str;
};
</script>

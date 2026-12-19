<template>
    <div class="env-inspector">
        <div v-if="missingCount > 0" class="env-alert">
            <i class="pi pi-exclamation-triangle" />
            <span>
                <strong>{{ missingCount }}</strong> required environment reference{{ missingCount === 1 ? '' : 's' }} could not be resolved (may cause <code>CreateContainerConfigError</code>).
            </span>
        </div>

        <div class="env-toolbar">
            <div class="toolbar-left">
                <IconField>
                    <InputIcon class="pi pi-search" />
                    <InputText v-model="searchQuery" placeholder="Search env vars or sources..." size="small" />
                </IconField>
                <Select
                    v-if="containers.length > 1"
                    v-model="containerFilter"
                    :options="containerOptions"
                    optionLabel="label"
                    optionValue="value"
                    placeholder="All containers"
                    size="small"
                    class="container-select"
                />
                <div class="filter-pills">
                    <Button
                        label="All"
                        size="small"
                        :severity="categoryFilter === 'all' ? 'primary' : 'secondary'"
                        :outlined="categoryFilter !== 'all'"
                        @click="categoryFilter = 'all'"
                    />
                    <Button
                        :label="`Issues (${missingCount + errorCount})`"
                        size="small"
                        :severity="categoryFilter === 'issues' ? 'danger' : 'secondary'"
                        :outlined="categoryFilter !== 'issues'"
                        @click="categoryFilter = 'issues'"
                    />
                    <Button
                        label="ConfigMaps"
                        size="small"
                        :severity="categoryFilter === 'configmap' ? 'primary' : 'secondary'"
                        :outlined="categoryFilter !== 'configmap'"
                        @click="categoryFilter = 'configmap'"
                    />
                    <Button
                        label="Secrets"
                        size="small"
                        :severity="categoryFilter === 'secret' ? 'primary' : 'secondary'"
                        :outlined="categoryFilter !== 'secret'"
                        @click="categoryFilter = 'secret'"
                    />
                </div>
            </div>

            <div class="toolbar-right">
                <Button
                    v-if="hasSensitiveValues"
                    :label="revealAllSecrets ? 'Hide Secrets' : 'Reveal Secrets'"
                    :icon="revealAllSecrets ? 'pi pi-eye-slash' : 'pi pi-eye'"
                    severity="secondary"
                    size="small"
                    outlined
                    @click="toggleRevealAll"
                />
                <RefreshData :reloadFunction="loadEnv" />
            </div>
        </div>

        <DataTable
            :value="filteredEntries"
            :loading="loading"
            paginator
            :rows="15"
            size="small"
            dataKey="rowKey"
        >
            <template #empty>No environment variables match the current filters.</template>
            <template #loading>Resolving container environment variables...</template>

            <Column field="container" header="Container" style="min-width: 10rem" sortable>
                <template #body="{ data }">
                    <div class="container-cell">
                        <span class="selectable">{{ data.container }}</span>
                        <Tag
                            v-if="data.containerType !== 'container'"
                            :value="data.containerType"
                            severity="info"
                        />
                    </div>
                </template>
            </Column>

            <Column field="name" header="Variable" style="min-width: 12rem" sortable>
                <template #body="{ data }">
                    <code class="selectable">{{ data.name }}</code>
                </template>
            </Column>

            <Column header="Value" style="min-width: 16rem">
                <template #body="{ data }">
                    <Tag
                        v-if="data.isBinary"
                        :value="`Binary (${data.byteLength} bytes)`"
                        severity="secondary"
                    />
                    <span v-else-if="data.status === 'dynamic'" class="text-muted">
                        Runtime value
                    </span>
                    <span v-else-if="data.status !== 'resolved'" class="status-detail-text">
                        {{ data.statusDetail || '-' }}
                    </span>
                    <div v-else class="value-cell">
                        <code v-if="!data.isSensitive || isRevealed(data.rowKey)" class="selectable value-text">
                            {{ data.value !== undefined ? data.value : '' }}
                        </code>
                        <code v-else class="masked-value">••••••••</code>

                        <Button
                            v-if="data.isSensitive"
                            :icon="isRevealed(data.rowKey) ? 'pi pi-eye-slash' : 'pi pi-eye'"
                            size="small"
                            text
                            rounded
                            severity="secondary"
                            :aria-label="isRevealed(data.rowKey) ? 'Hide value' : 'Reveal value'"
                            v-tooltip.top="isRevealed(data.rowKey) ? 'Hide' : 'Reveal'"
                            @click="toggleReveal(data.rowKey)"
                        />
                        <Button
                            v-if="data.value !== undefined"
                            icon="pi pi-copy"
                            size="small"
                            text
                            rounded
                            severity="secondary"
                            aria-label="Copy value"
                            v-tooltip.top="'Copy value'"
                            @click="copyValue(data.name, data.value)"
                        />
                    </div>
                </template>
            </Column>

            <Column field="sourceRef" header="Source" style="min-width: 14rem">
                <template #body="{ data }">
                    <span class="selectable source-text">{{ data.sourceRef }}</span>
                </template>
            </Column>

            <Column field="status" header="Status" style="min-width: 10rem" sortable>
                <template #body="{ data }">
                    <Tag
                        :value="statusLabel(data.status)"
                        :severity="statusSeverity(data.status)"
                        v-tooltip.top="data.statusDetail"
                    />
                </template>
            </Column>
        </DataTable>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Button from 'primevue/button';
import IconField from 'primevue/iconfield';
import InputIcon from 'primevue/inputicon';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { useToast } from 'primevue/usetoast';
import type { EnvResolveStatus, ResolvedEnvEntry } from '@common/rpcTypes';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

interface EnvRow extends ResolvedEnvEntry {
    rowKey: string;
}

const props = defineProps({
    podName: {
        type: String,
        required: true,
    },
});

const toast = useToast();
const loading = ref(true);
const entries = ref<EnvRow[]>([]);
const searchQuery = ref('');
const containerFilter = ref('__all__');
const categoryFilter = ref<'all' | 'issues' | 'configmap' | 'secret'>('all');
const revealedRows = ref<Set<string>>(new Set());

const containers = computed(() =>
    Array.from(new Set(entries.value.map((e) => e.container))).sort()
);

const containerOptions = computed(() => [
    { label: 'All containers', value: '__all__' },
    ...containers.value.map((c) => ({ label: c, value: c })),
]);

const missingCount = computed(
    () =>
        entries.value.filter(
            (e) => e.status === 'missing_resource' || e.status === 'missing_key'
        ).length
);

const errorCount = computed(
    () => entries.value.filter((e) => e.status === 'error').length
);

const hasSensitiveValues = computed(() =>
    entries.value.some((e) => e.isSensitive && e.status === 'resolved' && !e.isBinary)
);

const revealAllSecrets = computed(() => {
    const sensitive = entries.value.filter(
        (e) => e.isSensitive && e.status === 'resolved' && !e.isBinary
    );
    return sensitive.length > 0 && sensitive.every((e) => revealedRows.value.has(e.rowKey));
});

const filteredEntries = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    return entries.value.filter((entry) => {
        if (containerFilter.value !== '__all__' && entry.container !== containerFilter.value) {
            return false;
        }
        if (categoryFilter.value === 'issues') {
            if (
                entry.status !== 'missing_resource' &&
                entry.status !== 'missing_key' &&
                entry.status !== 'error'
            ) {
                return false;
            }
        } else if (categoryFilter.value === 'configmap') {
            if (entry.sourceKind !== 'configMapKey' && entry.sourceKind !== 'configMapRef') {
                return false;
            }
        } else if (categoryFilter.value === 'secret') {
            if (entry.sourceKind !== 'secretKey' && entry.sourceKind !== 'secretRef') {
                return false;
            }
        }
        if (q) {
            const haystack = `${entry.container} ${entry.name} ${entry.sourceRef} ${entry.statusDetail || ''}`.toLowerCase();
            if (!haystack.includes(q)) {
                return false;
            }
        }
        return true;
    });
});

const isRevealed = (rowKey: string) => revealedRows.value.has(rowKey);

const toggleReveal = (rowKey: string) => {
    const next = new Set(revealedRows.value);
    if (next.has(rowKey)) {
        next.delete(rowKey);
    } else {
        next.add(rowKey);
    }
    revealedRows.value = next;
};

const toggleRevealAll = () => {
    if (revealAllSecrets.value) {
        revealedRows.value = new Set();
    } else {
        revealedRows.value = new Set(
            entries.value
                .filter((e) => e.isSensitive && e.status === 'resolved' && !e.isBinary)
                .map((e) => e.rowKey)
        );
    }
};

const statusLabel = (status: EnvResolveStatus) => {
    switch (status) {
        case 'resolved':
            return 'Resolved';
        case 'missing_resource':
            return 'Missing Resource';
        case 'missing_key':
            return 'Missing Key';
        case 'optional_missing':
            return 'Optional (Missing)';
        case 'dynamic':
            return 'Dynamic';
        case 'error':
            return 'Error';
    }
};

const statusSeverity = (status: EnvResolveStatus) => {
    switch (status) {
        case 'resolved':
            return 'success';
        case 'missing_resource':
        case 'missing_key':
        case 'error':
            return 'danger';
        case 'optional_missing':
            return 'warn';
        case 'dynamic':
            return 'secondary';
    }
};

const copyValue = async (name: string, value: string) => {
    try {
        await navigator.clipboard.writeText(value);
        toast.add({ severity: 'success', summary: `Copied ${name}`, life: 2200 });
    } catch {
        toast.add({
            severity: 'warn',
            summary: 'Copy unavailable',
            detail: 'Clipboard access was blocked in this webview.',
            life: 3000,
        });
    }
};

const loadEnv = async () => {
    loading.value = true;
    revealedRows.value = new Set();
    try {
        const res = await rpcCall('pod.inspectEnv', {
            name: props.podName,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
        });
        entries.value = (res || []).map((entry, idx) => ({
            ...entry,
            rowKey: `${entry.containerType}:${entry.container}:${entry.name}:${entry.sourceRef}:${idx}`,
        }));
    } catch (err) {
        entries.value = [];
        toast.add({
            severity: 'error',
            summary: 'Failed to inspect env',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        loading.value = false;
    }
};

onMounted(() => {
    void loadEnv();
});
</script>

<style scoped>
.env-inspector {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
}

.env-alert {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.6rem 0.85rem;
    border-radius: 8px;
    border: 1px solid var(--red-500, #ef4444);
    background-color: var(--surface-card);
    font-size: 0.88rem;
}

.env-toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.55rem;
}

.toolbar-left,
.toolbar-right,
.filter-pills {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem;
}

.container-select {
    min-width: 11rem;
}

.container-cell,
.value-cell {
    display: flex;
    align-items: center;
    gap: 0.3rem;
}

.source-text,
.status-detail-text {
    font-size: 0.84rem;
    color: var(--text-color-secondary);
    word-break: break-word;
}

.value-text {
    word-break: break-all;
}

.masked-value {
    color: var(--text-color-secondary);
    letter-spacing: 0.1em;
}

.text-muted {
    color: var(--text-color-secondary);
    font-size: 0.84rem;
}
</style>

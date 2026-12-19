<template>
    <Card class="mt-3">
        <template #title>
            <div class="triage-header">
                <div class="triage-title-group">
                    <span>Needs Attention</span>
                    <Tag v-if="criticalCount > 0" severity="danger" :value="`${criticalCount} Critical`" />
                    <Tag v-if="warningCount > 0" severity="warn" :value="`${warningCount} Warning`" />
                    <Tag v-if="issues.length === 0" severity="success" value="All Clear" />
                </div>
                <Button
                    icon="pi pi-refresh"
                    size="small"
                    text
                    rounded
                    severity="secondary"
                    :loading="loading"
                    aria-label="Refresh triage feed"
                    v-tooltip.left="'Refresh cluster status'"
                    @click="$emit('refresh')"
                />
            </div>
        </template>
        <template #content>
            <div v-if="issues.length === 0" class="triage-empty">
                <i class="pi pi-check-circle triage-empty-icon" />
                <span>All monitored Nodes, Pods, Workloads, Jobs, and PVCs look healthy.</span>
            </div>

            <template v-else>
                <div class="triage-filters">
                    <div class="severity-pills">
                        <Button
                            label="All"
                            size="small"
                            :severity="severityFilter === 'all' ? 'primary' : 'secondary'"
                            :outlined="severityFilter !== 'all'"
                            @click="severityFilter = 'all'"
                        />
                        <Button
                            :label="`Critical (${criticalCount})`"
                            size="small"
                            :severity="severityFilter === 'critical' ? 'danger' : 'secondary'"
                            :outlined="severityFilter !== 'critical'"
                            @click="severityFilter = 'critical'"
                        />
                        <Button
                            :label="`Warning (${warningCount})`"
                            size="small"
                            :severity="severityFilter === 'warning' ? 'warn' : 'secondary'"
                            :outlined="severityFilter !== 'warning'"
                            @click="severityFilter = 'warning'"
                        />
                    </div>

                    <div class="filter-inputs">
                        <Select
                            v-if="namespaces.length > 1"
                            v-model="namespaceFilter"
                            :options="namespaceOptions"
                            optionLabel="label"
                            optionValue="value"
                            placeholder="All namespaces"
                            size="small"
                            class="ns-select"
                        />
                        <IconField>
                            <InputIcon class="pi pi-search" />
                            <InputText
                                v-model="searchQuery"
                                placeholder="Filter issues..."
                                size="small"
                            />
                        </IconField>
                    </div>
                </div>

                <div v-if="filteredIssues.length === 0" class="triage-no-match">
                    No issues match the current filters.
                </div>

                <div v-else class="triage-list">
                    <div
                        v-for="issue in filteredIssues"
                        :key="issue.id"
                        class="triage-row"
                        :class="`triage-${issue.severity}`"
                    >
                        <div class="triage-row-main">
                            <div class="triage-row-top">
                                <Tag
                                    :value="issue.severity.toUpperCase()"
                                    :severity="issue.severity === 'critical' ? 'danger' : 'warn'"
                                />
                                <span class="kind-chip">{{ issue.kind }}</span>
                                <Button
                                    :label="issue.namespace ? `${issue.namespace}/${issue.name}` : issue.name"
                                    variant="link"
                                    size="small"
                                    class="issue-link"
                                    @click="openIssue(issue)"
                                />
                                <Tag :value="issue.reason" severity="secondary" />
                                <span v-if="issue.restarts" class="restarts-badge">
                                    <i class="pi pi-replay" /> {{ issue.restarts }}
                                </span>
                            </div>
                            <div v-if="issue.message" class="triage-message" :title="issue.message">
                                {{ truncate(issue.message, 160) }}
                            </div>
                        </div>

                        <div class="triage-actions">
                            <Button
                                v-if="supportsLogs(issue)"
                                icon="pi pi-align-left"
                                size="small"
                                text
                                rounded
                                severity="secondary"
                                aria-label="View logs"
                                v-tooltip.top="'Logs'"
                                @click="openLogs(issue)"
                            />
                            <DiagnoseResource
                                :resourceType="issue.resourceType"
                                :resourceName="issue.name"
                                :displayKind="issue.kind"
                                :namespaced="issue.kind !== 'Node'"
                                :namespaceOverride="issue.namespace"
                                :compact="true"
                            />
                            <Button
                                icon="pi pi-arrow-right"
                                size="small"
                                text
                                rounded
                                severity="secondary"
                                aria-label="Open resource"
                                v-tooltip.top="'Open resource'"
                                @click="openIssue(issue)"
                            />
                        </div>
                    </div>
                </div>
            </template>
        </template>
    </Card>
</template>

<script setup lang="ts">
import { computed, ref, type PropType } from 'vue';
import { useRouter } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import IconField from 'primevue/iconfield';
import InputIcon from 'primevue/inputicon';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import type { ClusterIssue } from '@common/rpcTypes';
import { globalStore } from '@src/store/store';
import DiagnoseResource from '../common/DiagnoseResource.vue';

const props = defineProps({
    issues: {
        type: Array as PropType<ClusterIssue[]>,
        required: true,
    },
    loading: {
        type: Boolean,
        default: false,
    },
});

defineEmits<{
    (e: 'refresh'): void;
}>();

const router = useRouter();
const severityFilter = ref<'all' | 'critical' | 'warning'>('all');
const namespaceFilter = ref<string>('__all__');
const searchQuery = ref('');

const criticalCount = computed(
    () => props.issues.filter((i) => i.severity === 'critical').length
);
const warningCount = computed(
    () => props.issues.filter((i) => i.severity === 'warning').length
);

const namespaces = computed(() => {
    const nsSet = new Set<string>();
    for (const issue of props.issues) {
        if (issue.namespace) {
            nsSet.add(issue.namespace);
        }
    }
    return Array.from(nsSet).sort();
});

const namespaceOptions = computed(() => [
    { label: 'All namespaces', value: '__all__' },
    ...namespaces.value.map((ns) => ({ label: ns, value: ns })),
]);

const filteredIssues = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    return props.issues.filter((issue) => {
        if (severityFilter.value !== 'all' && issue.severity !== severityFilter.value) {
            return false;
        }
        if (namespaceFilter.value !== '__all__' && issue.namespace !== namespaceFilter.value) {
            return false;
        }
        if (q) {
            const haystack = `${issue.kind} ${issue.namespace || ''} ${issue.name} ${issue.reason} ${issue.message}`.toLowerCase();
            if (!haystack.includes(q)) {
                return false;
            }
        }
        return true;
    });
});

const supportsLogs = (issue: ClusterIssue): boolean =>
    issue.kind === 'Pod' || issue.kind === 'Deployment';

const navigateToIssue = (issue: ClusterIssue, query?: Record<string, string>) => {
    if (issue.namespace) {
        globalStore.setNamespace(issue.namespace);
    } else {
        globalStore.setNamespace(null);
    }

    switch (issue.kind) {
        case 'Pod':
            router.push({ name: 'podoverview', params: { podname: issue.name }, query });
            break;
        case 'Deployment':
            router.push({ name: 'deploymentoverview', params: { depname: issue.name }, query });
            break;
        case 'Node':
            router.push({ name: 'nodeoverview', params: { nodename: issue.name } });
            break;
        default:
            router.push({
                name: 'genericresourceoverview',
                params: { kind: issue.resourceType, name: issue.name },
                query: { displayKind: issue.kind, namespaced: 'true' },
            });
            break;
    }
};

const openIssue = (issue: ClusterIssue) => navigateToIssue(issue);

const openLogs = (issue: ClusterIssue) => {
    if (issue.kind === 'Pod') {
        navigateToIssue(issue, { tab: '1' });
        return;
    }
    navigateToIssue(issue);
};

const truncate = (value: string, maxLen: number): string =>
    value.length > maxLen ? `${value.slice(0, maxLen - 3)}...` : value;
</script>

<style scoped>
.triage-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
}

.triage-title-group {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
}

.triage-empty {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    color: var(--text-color-secondary);
    padding: 0.5rem 0;
}

.triage-empty-icon {
    color: var(--green-500, #22c55e);
    font-size: 1.2rem;
}

.triage-filters {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-bottom: 0.75rem;
}

.severity-pills {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
}

.filter-inputs {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
}

.ns-select {
    min-width: 11rem;
}

.triage-no-match {
    color: var(--text-color-secondary);
    font-size: 0.9rem;
    padding: 0.5rem 0;
}

.triage-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    max-height: 22rem;
    overflow-y: auto;
}

.triage-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    padding: 0.65rem 0.85rem;
    border-radius: 6px;
    border: 1px solid var(--surface-border);
    border-left-width: 3px;
    background-color: var(--surface-card);
}

.triage-row.triage-critical {
    border-left-color: var(--red-500, #ef4444);
}

.triage-row.triage-warning {
    border-left-color: var(--orange-500, #f59e0b);
}

.triage-row-main {
    min-width: 0;
    flex: 1;
}

.triage-row-top {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
}

.kind-chip {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-color-secondary);
    text-transform: uppercase;
}

.issue-link {
    padding: 0;
    font-weight: 600;
}

.restarts-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.78rem;
    color: var(--text-color-secondary);
}

.triage-message {
    margin-top: 0.25rem;
    font-size: 0.83rem;
    color: var(--text-color-secondary);
    word-break: break-word;
}

.triage-actions {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    flex-shrink: 0;
}
</style>

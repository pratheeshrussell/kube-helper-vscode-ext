<template>
    <div class="timeline-view">
        <div class="timeline-header">
            <div class="timeline-title-group">
                <h3>Events</h3>
                <span class="event-count">
                    {{ activeFilterCount > 0 ? `${filteredEvents.length} / ${allEvents.length}` : filteredEvents.length }}
                </span>
            </div>
            <div class="timeline-controls">
                <Button
                    icon="pi pi-exclamation-triangle"
                    :label="filters.warningOnly ? 'Warnings' : undefined"
                    :severity="filters.warningOnly ? 'warn' : 'secondary'"
                    :text="!filters.warningOnly"
                    size="small"
                    aria-label="Toggle warnings only"
                    v-tooltip.bottom="filters.warningOnly ? 'Showing warnings only (click for all)' : 'Show warnings only'"
                    @click="filters.warningOnly = !filters.warningOnly"
                />
                <Button
                    icon="pi pi-filter"
                    :label="activeFilterCount > 0 ? `${activeFilterCount}` : undefined"
                    :severity="activeFilterCount > 0 ? 'primary' : 'secondary'"
                    text
                    size="small"
                    aria-label="Filter events"
                    v-tooltip.bottom="'Filters'"
                    @click="showFilterDialog = true"
                />
                <Button
                    icon="pi pi-trash"
                    text
                    size="small"
                    severity="danger"
                    aria-label="Clear timeline"
                    v-tooltip.bottom="'Clear events'"
                    @click="clearTimeline"
                />
                <Button
                    v-if="collapsible"
                    icon="pi pi-times"
                    text
                    size="small"
                    severity="secondary"
                    aria-label="Hide events panel"
                    v-tooltip.bottom="'Hide events panel'"
                    @click="$emit('collapse')"
                />
            </div>
        </div>

        <!-- Filter Dialog -->
        <Dialog v-model:visible="showFilterDialog" header="Filter Timeline" :modal="true" style="width: 32rem">
            <div class="filter-options">
                <div class="field-checkbox">
                    <Checkbox v-model="filters.warningOnly" inputId="warningOnly" :binary="true" />
                    <label for="warningOnly">Show warnings only</label>
                </div>

                <Divider />

                <div class="field">
                    <label class="d-block mb-1 fw-semibold">Resource Kinds</label>
                    <MultiSelect
                        v-model="filters.resourceKinds"
                        :options="availableResourceKinds"
                        placeholder="All resource kinds"
                        filter
                        display="chip"
                        class="w-100"
                    />
                </div>

                <div class="field">
                    <label class="d-block mb-1 fw-semibold">Namespaces</label>
                    <MultiSelect
                        v-model="filters.namespaces"
                        :options="availableNamespaces"
                        placeholder="All namespaces"
                        filter
                        display="chip"
                        class="w-100"
                    />
                </div>

                <div class="field">
                    <label class="d-block mb-1 fw-semibold">Search</label>
                    <InputText v-model="filters.searchText" placeholder="Search events..." class="w-100" />
                </div>

                <div class="d-flex justify-content-end gap-2 mt-2">
                    <Button label="Reset" text severity="secondary" @click="resetFilters" />
                    <Button label="Done" @click="showFilterDialog = false" />
                </div>
            </div>
        </Dialog>

        <!-- Timeline Events -->
        <div class="timeline-scroll">
            <Timeline v-if="visibleEvents.length > 0" :value="visibleEvents" align="left">
                <template #marker="slotProps">
                    <span
                        class="timeline-dot"
                        :class="`dot-${(slotProps.item?.eventType || 'NORMAL').toLowerCase()}`"
                    />
                </template>
                <template #content="slotProps">
                    <TimelineEventItem :event="slotProps.item" @navigate="navigateToResource" />
                </template>
            </Timeline>

            <div v-if="remainingCount > 0" class="load-more-row">
                <Button
                    :label="`Show more (${Math.min(PAGE_SIZE, remainingCount)} of ${remainingCount} remaining)`"
                    size="small"
                    severity="secondary"
                    text
                    @click="visibleLimit += PAGE_SIZE"
                />
            </div>

            <div v-if="filteredEvents.length === 0" class="no-events">
                <i class="pi pi-inbox" style="font-size: 1.75rem; color: var(--text-color-secondary)"></i>
                <p>No events to display</p>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { TimelineEvent, TimelineFilter } from '../../types/timeline.types';
import TimelineEventItem from './TimelineEventItem.vue';
import { rpcCall, usePushEvent } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

// PrimeVue components
import Timeline from 'primevue/timeline';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Checkbox from 'primevue/checkbox';
import Divider from 'primevue/divider';
import InputText from 'primevue/inputtext';
import MultiSelect from 'primevue/multiselect';

defineProps({
    collapsible: {
        type: Boolean,
        default: false,
    },
});

defineEmits<{
    (e: 'collapse'): void;
}>();

const router = useRouter();
const allEvents = ref<TimelineEvent[]>([]);
const showFilterDialog = ref(false);
const PAGE_SIZE = 30;
const visibleLimit = ref(PAGE_SIZE);

const filters = ref<TimelineFilter>({
    warningOnly: false,
    resourceKinds: [],
    namespaces: [],
    searchText: '',
});

const availableResourceKinds = computed(() => {
    const kinds = new Set<string>();
    for (const ev of allEvents.value) {
        if (ev.resourceKind) kinds.add(ev.resourceKind);
    }
    return Array.from(kinds).sort();
});

const availableNamespaces = computed(() => {
    const namespaces = new Set<string>();
    for (const ev of allEvents.value) {
        if (ev.namespace) namespaces.add(ev.namespace);
    }
    return Array.from(namespaces).sort();
});

const activeFilterCount = computed(() => {
    let count = 0;
    if (filters.value.warningOnly) count++;
    if (filters.value.resourceKinds.length > 0) count++;
    if (filters.value.namespaces.length > 0) count++;
    if (filters.value.searchText.trim().length > 0) count++;
    return count;
});

const resetFilters = () => {
    filters.value = {
        warningOnly: false,
        resourceKinds: [],
        namespaces: [],
        searchText: '',
    };
};

// Computed filtered events
const filteredEvents = computed(() => {
    return allEvents.value
        .filter((event) => {
            if (filters.value.warningOnly && event.eventType !== 'WARNING') {
                return false;
            }
            if (
                filters.value.resourceKinds.length > 0 &&
                !filters.value.resourceKinds.includes(event.resourceKind)
            ) {
                return false;
            }
            if (
                filters.value.namespaces.length > 0 &&
                !filters.value.namespaces.includes(event.namespace)
            ) {
                return false;
            }
            if (
                filters.value.searchText &&
                !event.message.toLowerCase().includes(filters.value.searchText.toLowerCase()) &&
                !event.resourceName.toLowerCase().includes(filters.value.searchText.toLowerCase())
            ) {
                return false;
            }
            return true;
        })
        .sort((a, b) => {
            const dateA = new Date(a.timestamp).getTime();
            const dateB = new Date(b.timestamp).getTime();
            return dateB - dateA;
        });
});

const visibleEvents = computed(() => filteredEvents.value.slice(0, visibleLimit.value));
const remainingCount = computed(() => Math.max(0, filteredEvents.value.length - visibleEvents.value.length));

watch(
    filters,
    () => {
        visibleLimit.value = PAGE_SIZE;
    },
    { deep: true }
);

usePushEvent('timelineEventsSnapshot', (events) => {
    allEvents.value = (events || []) as TimelineEvent[];
});

usePushEvent('timelineEventNew', (event) => {
    if (event) {
        allEvents.value.push(event as TimelineEvent);
    }
});

const loadEvents = async () => {
    try {
        const events = await rpcCall('timeline.getEvents');
        allEvents.value = (events || []) as TimelineEvent[];
    } catch (err) {
        console.error('Failed to load timeline events:', err);
    }
};

const clearTimeline = async () => {
    try {
        await rpcCall('timeline.clear');
        allEvents.value = [];
    } catch (err) {
        console.error('Failed to clear timeline:', err);
    }
};

const DEDICATED_KIND_ROUTES: Record<string, { routeName: string; paramKey: string; namespaced: boolean }> = {
    Pod: { routeName: 'podoverview', paramKey: 'podname', namespaced: true },
    Deployment: { routeName: 'deploymentoverview', paramKey: 'depname', namespaced: true },
    ReplicaSet: { routeName: 'replsetoverview', paramKey: 'rsname', namespaced: true },
    Service: { routeName: 'svcoverview', paramKey: 'svcname', namespaced: true },
    ConfigMap: { routeName: 'configmapoverview', paramKey: 'cmname', namespaced: true },
    Secret: { routeName: 'secretoverview', paramKey: 'secretname', namespaced: true },
    Ingress: { routeName: 'ingressoverview', paramKey: 'ingressname', namespaced: true },
    ServiceAccount: { routeName: 'saoverview', paramKey: 'saname', namespaced: true },
    Role: { routeName: 'roleoverview', paramKey: 'rolename', namespaced: true },
    RoleBinding: { routeName: 'rolebindoverview', paramKey: 'rolebindname', namespaced: true },
    Node: { routeName: 'nodeoverview', paramKey: 'nodename', namespaced: false },
    ClusterRole: { routeName: 'clusterRoleoverview', paramKey: 'crname', namespaced: false },
    ClusterRoleBinding: { routeName: 'clusterRoleBindoverview', paramKey: 'crbname', namespaced: false },
};

const navigateToResource = (event: TimelineEvent) => {
    if (!event.resourceKind || !event.resourceName) {
        return;
    }

    const dedicated = DEDICATED_KIND_ROUTES[event.resourceKind];
    if (dedicated) {
        if (dedicated.namespaced && event.namespace) {
            globalStore.setNamespace(event.namespace);
        } else if (!dedicated.namespaced) {
            globalStore.setNamespace(null);
        }
        router.push({
            name: dedicated.routeName,
            params: { [dedicated.paramKey]: event.resourceName },
        });
        return;
    }

    const isNamespaced = Boolean(event.namespace);
    if (isNamespaced) {
        globalStore.setNamespace(event.namespace);
    }
    router.push({
        name: 'genericresourceoverview',
        params: { kind: event.resourceKind.toLowerCase(), name: event.resourceName },
        query: {
            namespaced: isNamespaced ? 'true' : 'false',
            displayKind: event.resourceKind,
        },
    });
};

onMounted(() => {
    loadEvents();
});
</script>

<style scoped>
.timeline-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    min-width: 0;
    font-family: var(--vscode-font-family, inherit);
}

.timeline-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 0 0.5rem;
    border-bottom: 1px solid var(--surface-border);
    flex-shrink: 0;
}

.timeline-title-group {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
}

.timeline-header h3 {
    margin: 0;
    font-size: 0.92rem;
    font-weight: 600;
}

.event-count {
    font-size: 0.72rem;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background-color: var(--surface-card);
    border: 1px solid var(--surface-border);
    color: var(--text-color-secondary);
    white-space: nowrap;
}

.timeline-controls {
    display: flex;
    align-items: center;
    gap: 0.15rem;
    flex-shrink: 0;
}

.timeline-scroll {
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 0.6rem 0.25rem 0.5rem 0.1rem;
}

.timeline-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-top: 0.45rem;
    flex-shrink: 0;
    background-color: var(--p-sky-400, #38bdf8);
}

.timeline-dot.dot-warning {
    background-color: var(--p-amber-400, #fbbf24);
}

.timeline-dot.dot-deleted {
    background-color: var(--p-red-400, #f87171);
}

.load-more-row {
    display: flex;
    justify-content: center;
    padding: 0.35rem 0 0.5rem;
}

.filter-options {
    display: flex;
    flex-direction: column;
    gap: 1rem;
}

.field-checkbox {
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.no-events {
    text-align: center;
    padding: 2rem;
    color: var(--text-color-secondary);
}

.no-events p {
    margin-top: 1rem;
}

/* Tighten PrimeVue Timeline layout and prevent horizontal flex overflow */
:deep(.p-timeline) {
    width: 100%;
    min-width: 0;
}

:deep(.p-timeline-event) {
    min-height: 0;
    min-width: 0;
}

:deep(.p-timeline-event-opposite) {
    display: none;
}

:deep(.p-timeline-event-separator) {
    flex: 0 0 auto;
}

:deep(.p-timeline-event-content) {
    flex: 1 1 0%;
    min-width: 0;
    padding: 0 0 0.45rem 0.55rem;
}
</style>

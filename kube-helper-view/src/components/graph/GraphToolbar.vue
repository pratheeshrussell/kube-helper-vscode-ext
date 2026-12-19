<template>
    <div class="graph-toolbar">
        <div class="toolbar-left">
            <IconField class="search-field">
                <InputIcon class="pi pi-search" />
                <InputText
                    :modelValue="searchQuery"
                    @update:modelValue="$emit('update:searchQuery', $event || '')"
                    placeholder="Search resources..."
                    class="search-input"
                />
            </IconField>

            <div class="filter-pill-group">
                <Button
                    icon="pi pi-sitemap"
                    label="Workloads"
                    size="small"
                    :severity="viewMode === 'workload' ? 'primary' : 'secondary'"
                    :outlined="viewMode !== 'workload'"
                    @click="$emit('update:viewMode', 'workload')"
                    v-tooltip.bottom="'Ownership hierarchy (Deployments ➔ ReplicaSets ➔ Pods)'"
                />
                <Button
                    icon="pi pi-globe"
                    label="Traffic Flow"
                    size="small"
                    :severity="viewMode === 'traffic' ? 'primary' : 'secondary'"
                    :outlined="viewMode !== 'traffic'"
                    @click="$emit('update:viewMode', 'traffic')"
                    v-tooltip.bottom="'Network routing topology (Internet ➔ Ingress ➔ Service ➔ Endpoints)'"
                />
            </div>

            <div class="filter-pill-group" v-if="viewMode === 'workload'">
                <Button
                    label="All"
                    size="small"
                    :severity="healthFilter === 'all' ? 'primary' : 'secondary'"
                    :outlined="healthFilter !== 'all'"
                    @click="$emit('update:healthFilter', 'all')"
                />
                <Button
                    label="Degraded ⚠️"
                    size="small"
                    :severity="healthFilter === 'degraded' ? 'danger' : 'secondary'"
                    :outlined="healthFilter !== 'degraded'"
                    @click="$emit('update:healthFilter', 'degraded')"
                    v-tooltip.bottom="'Show only failing or degraded resources'"
                />
                <Button
                    label="Progressing 🔄"
                    size="small"
                    :severity="healthFilter === 'progressing' ? 'warn' : 'secondary'"
                    :outlined="healthFilter !== 'progressing'"
                    @click="$emit('update:healthFilter', 'progressing')"
                    v-tooltip.bottom="'Show starting or updating resources'"
                />
                <Button
                    label="Healthy ✅"
                    size="small"
                    :severity="healthFilter === 'healthy' ? 'success' : 'secondary'"
                    :outlined="healthFilter !== 'healthy'"
                    @click="$emit('update:healthFilter', 'healthy')"
                    v-tooltip.bottom="'Show healthy resources'"
                />
            </div>

            <Button
                icon="pi pi-bolt"
                :label="isBlastMode ? 'Blast Radius: ON' : 'Blast Radius'"
                :severity="isBlastMode ? 'warn' : 'secondary'"
                :outlined="!isBlastMode"
                size="small"
                @click="$emit('toggle-blast-mode')"
                v-tooltip.bottom="'Click any node to highlight all upstream & downstream impacted resources [B]'"
            />

            <Button
                v-if="brokenLinkCount > 0 || warningLinkCount > 0"
                icon="pi pi-exclamation-triangle"
                :label="
                    brokenLinkCount > 0
                        ? `Broken (${brokenLinkCount})`
                        : `Link Warnings (${warningLinkCount})`
                "
                :severity="brokenLinkCount > 0 ? 'danger' : 'warn'"
                :outlined="!showBrokenOnly"
                size="small"
                @click="$emit('toggle-broken-only')"
                v-tooltip.bottom="
                    brokenLinkCount > 0
                        ? 'Focus on broken links and missing resource references'
                        : 'Focus on link warnings (e.g. undeclared containerPort)'
                "
            />

            <Select
                v-if="viewMode === 'workload'"
                :modelValue="category"
                @update:modelValue="$emit('update:category', $event)"
                :options="categoryOptions"
                optionLabel="label"
                optionValue="value"
                placeholder="Category"
                class="category-select"
            />
        </div>

        <div class="toolbar-right">
            <Button
                :icon="layoutDirection === 'LR' ? 'pi pi-arrows-h' : 'pi pi-arrows-v'"
                :label="layoutDirection === 'LR' ? 'Horizontal (LR)' : 'Vertical (TB)'"
                severity="secondary"
                size="small"
                outlined
                @click="$emit('toggle-layout')"
                v-tooltip.bottom="'Toggle horizontal (left-to-right) or vertical (top-to-bottom) layout'"
            />

            <Button
                :icon="isGroupPods ? 'pi pi-th-large' : 'pi pi-table'"
                :label="isGroupPods ? 'Grouped Pods' : 'Ungrouped Pods'"
                :severity="isGroupPods ? 'primary' : 'secondary'"
                size="small"
                outlined
                @click="$emit('toggle-group-pods')"
                v-tooltip.bottom="'Toggle compact grouping of replica pods'"
            />

            <Button
                v-if="viewMode === 'workload'"
                icon="pi pi-sort-alt"
                label="Toggle All"
                severity="secondary"
                size="small"
                outlined
                @click="$emit('toggle-expand-all')"
                v-tooltip.bottom="'Expand or collapse all subtrees'"
            />

            <Button
                icon="pi pi-arrows-alt"
                label="Fit View"
                severity="secondary"
                size="small"
                outlined
                @click="$emit('fit-view')"
                v-tooltip.bottom="'Fit graph to screen [F]'"
            />

            <Button
                icon="pi pi-refresh"
                severity="secondary"
                size="small"
                outlined
                @click="$emit('refresh')"
                v-tooltip.bottom="'Refresh resources'"
            />

            <Button
                icon="pi pi-question-circle"
                severity="secondary"
                size="small"
                text
                rounded
                v-tooltip.bottom="'Shortcuts:\n[F] Fit view\n[B] Blast Radius mode\n[G] Toggle group\n[H] Toggle layout (LR/TB)\n[1] Workloads view\n[2] Traffic view\n[Esc] Clear selection'"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import type { PropType } from 'vue';
import InputText from 'primevue/inputtext';
import IconField from 'primevue/iconfield';
import InputIcon from 'primevue/inputicon';
import Button from 'primevue/button';
import Select from 'primevue/select';
import type { GraphViewMode, LayoutDirection } from '../../types/graph.type';

export type HealthFilter = 'all' | 'degraded' | 'progressing' | 'healthy';

defineProps({
    searchQuery: { type: String, required: true },
    viewMode: { type: String as PropType<GraphViewMode>, required: true },
    healthFilter: { type: String as PropType<HealthFilter>, required: true },
    category: { type: String, required: true },
    categoryOptions: {
        type: Array as PropType<Array<{ label: string; value: string }>>,
        required: true,
    },
    layoutDirection: { type: String as PropType<LayoutDirection>, required: true },
    isGroupPods: { type: Boolean, required: true },
    isBlastMode: { type: Boolean, default: false },
    brokenLinkCount: { type: Number, default: 0 },
    warningLinkCount: { type: Number, default: 0 },
    showBrokenOnly: { type: Boolean, default: false },
});

defineEmits<{
    (e: 'update:searchQuery', value: string): void;
    (e: 'update:viewMode', value: GraphViewMode): void;
    (e: 'update:healthFilter', value: HealthFilter): void;
    (e: 'update:category', value: string): void;
    (e: 'toggle-layout'): void;
    (e: 'toggle-group-pods'): void;
    (e: 'toggle-expand-all'): void;
    (e: 'toggle-blast-mode'): void;
    (e: 'toggle-broken-only'): void;
    (e: 'fit-view'): void;
    (e: 'refresh'): void;
}>();
</script>

<style scoped>
.graph-toolbar {
    padding: 0.6rem 1rem;
    background-color: var(--surface-card, #1e1e1e);
    border-bottom: 1px solid var(--surface-border, #333);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.8rem;
    flex-wrap: wrap;
}

.toolbar-left {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
}

.filter-pill-group {
    display: flex;
    gap: 0.25rem;
    align-items: center;
}

.category-select {
    width: 150px;
}

.toolbar-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
}

.search-input {
    width: 200px;
}
</style>

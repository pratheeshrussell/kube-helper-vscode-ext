<template>
    <div class="dashboard-tab" :class="{ 'timeline-collapsed': timelineCollapsed }">
        <div class="dashboard-left">
            <ClusterOverview
                :timelineVisible="!timelineCollapsed"
                @navigate="handleNavigation"
                @toggle-timeline="timelineCollapsed = !timelineCollapsed"
            />
        </div>
        <template v-if="!timelineCollapsed">
            <div class="dashboard-right">
                <TimelineView
                    :collapsible="true"
                    @collapse="timelineCollapsed = true"
                />
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import ClusterOverview from './ClusterOverview.vue';
import TimelineView from '../timeline/TimelineView.vue';

const router = useRouter();
const timelineCollapsed = ref(false);

const handleNavigation = (view: string) => {
    router.push({ name: 'clusteroverview', query: { tab: view } });
};
</script>

<style scoped>
.dashboard-tab {
    display: flex;
    align-items: flex-start;
    width: 100%;
    min-width: 0;
    gap: 0;
}

.dashboard-left {
    flex: 1 1 0%;
    min-width: 0;
}

.dashboard-right {
    flex: 0 0 34%;
    max-width: 420px;
    min-width: 280px;
    position: sticky;
    top: 0;
    height: calc(100vh - 8.25rem);
    max-height: calc(100vh - 8.25rem);
    display: flex;
    flex-direction: column;
    padding: 0.65rem 0.75rem;
    border-left: 1px solid var(--surface-border);
    overflow: hidden;
}

@media (max-width: 1024px) {
    .dashboard-tab {
        flex-direction: column;
        align-items: stretch;
    }

    .dashboard-left,
    .dashboard-right {
        flex: 1 1 auto;
        max-width: none;
        min-width: 0;
    }

    .dashboard-right {
        position: static;
        height: 26rem;
        max-height: 26rem;
        border-left: none;
        border-top: 1px solid var(--surface-border);
    }
}
</style>

<template>
    <div class="cluster-overview">
        <!-- Compact Header Strip -->
        <div class="overview-header">
            <div class="header-left">
                <span class="health-dot" :class="`health-${overallHealth}`" />
                <span class="context-title">{{ contextName || 'Cluster' }}</span>
                <Tag
                    v-if="criticalIssueCount > 0"
                    severity="danger"
                    :value="`${criticalIssueCount} Critical`"
                />
                <Tag
                    v-if="warningIssueCount > 0"
                    severity="warn"
                    :value="`${warningIssueCount} Warning`"
                />
                <Tag
                    v-if="criticalIssueCount === 0 && warningIssueCount === 0 && lastUpdatedLabel"
                    severity="success"
                    value="Healthy"
                />
                <span v-if="lastUpdatedLabel" class="updated-meta">
                    Updated {{ lastUpdatedLabel }}
                </span>
            </div>

            <div class="header-actions">
                <Button
                    v-if="isArgoCDPresent"
                    label="ArgoCD"
                    size="small"
                    severity="secondary"
                    outlined
                    icon="pi pi-external-link"
                    @click="manageArgoCD"
                />
                <Button
                    icon="pi pi-refresh"
                    label="Refresh"
                    size="small"
                    severity="secondary"
                    outlined
                    :loading="loadingStats"
                    @click="refreshAll"
                />
                <Button
                    v-if="!timelineVisible"
                    icon="pi pi-history"
                    label="Events"
                    size="small"
                    severity="secondary"
                    outlined
                    @click="emit('toggle-timeline')"
                />
            </div>
        </div>

        <!-- 4-Column KPI Grid -->
        <div class="kpi-grid">
            <div class="kpi-tile clickable" @click="emit('navigate', 'pods')">
                <div class="kpi-icon-wrap">
                    <i class="pi pi-box kpi-icon" />
                </div>
                <div class="kpi-body">
                    <div class="kpi-label">Pods</div>
                    <div class="kpi-value">
                        {{ stats.pods.running }}<span class="kpi-total"> / {{ stats.pods.total }}</span>
                    </div>
                    <div class="kpi-meta" v-if="stats.pods.failed > 0 || stats.pods.pending > 0">
                        <span class="text-danger" v-if="stats.pods.failed > 0">{{ stats.pods.failed }} failed</span>
                        <span class="text-warn" v-if="stats.pods.pending > 0">{{ stats.pods.pending }} pending</span>
                    </div>
                    <div class="kpi-meta text-muted" v-else>running</div>
                </div>
            </div>

            <div class="kpi-tile clickable" @click="emit('navigate', 'nodes')">
                <div class="kpi-icon-wrap">
                    <i class="pi pi-server kpi-icon" />
                </div>
                <div class="kpi-body">
                    <div class="kpi-label">Nodes</div>
                    <div class="kpi-value">
                        {{ stats.nodes.ready }}<span class="kpi-total"> / {{ stats.nodes.total }}</span>
                    </div>
                    <div class="kpi-meta text-danger" v-if="stats.nodes.notReady > 0">
                        {{ stats.nodes.notReady }} not ready
                    </div>
                    <div class="kpi-meta text-muted" v-else>ready</div>
                </div>
            </div>

            <div class="kpi-tile">
                <div class="kpi-icon-wrap">
                    <i class="pi pi-sitemap kpi-icon" />
                </div>
                <div class="kpi-body">
                    <div class="kpi-label">Deployments</div>
                    <div class="kpi-value">
                        {{ stats.deployments.ready }}<span class="kpi-total"> / {{ stats.deployments.total }}</span>
                    </div>
                    <div class="kpi-meta text-warn" v-if="stats.deployments.failed > 0">
                        {{ stats.deployments.failed }} degraded
                    </div>
                    <div class="kpi-meta text-muted" v-else>ready</div>
                </div>
            </div>

            <div class="kpi-tile">
                <div class="kpi-icon-wrap">
                    <i class="pi pi-circle kpi-icon" />
                </div>
                <div class="kpi-body">
                    <div class="kpi-label">Services</div>
                    <div class="kpi-value">{{ stats.services.total }}</div>
                    <div class="kpi-meta text-muted">active</div>
                </div>
            </div>
        </div>

        <!-- Triage-First Above the Fold -->
        <ClusterTriageFeed
            :issues="stats.issues"
            :loading="loadingStats"
            :showRefresh="false"
            @refresh="refreshAll"
        />

        <!-- Resource Usage (Compact Banner or 2-Column Grid) -->
        <div v-if="metricsUnavailable" class="metrics-banner">
            <i class="pi pi-chart-bar" />
            <span>Live CPU/Memory metrics unavailable — install <code>metrics-server</code> to enable node &amp; pod usage.</span>
        </div>
        <div v-else-if="nodeMetrics.length > 0 || topPods.length > 0" class="metrics-grid">
            <Card v-if="nodeMetrics.length > 0">
                <template #title>
                    <span class="section-card-title">Node Usage</span>
                </template>
                <template #content>
                    <div class="node-metrics-list">
                        <div v-for="node in nodeMetrics" :key="node.name" class="node-metric-item">
                            <div class="node-metric-header">
                                <strong>{{ node.name }}</strong>
                                <span class="node-metric-values">
                                    {{ node.cpu }} ({{ node.cpuPercent }}%) · {{ node.memory }} ({{ node.memoryPercent }}%)
                                </span>
                            </div>
                            <div class="metric-bars">
                                <div class="metric-bar-row">
                                    <span class="metric-label">CPU</span>
                                    <ProgressBar
                                        :value="node.cpuPercent"
                                        :showValue="false"
                                        class="metric-bar"
                                        :class="barLevelClass(node.cpuPercent)"
                                    />
                                </div>
                                <div class="metric-bar-row">
                                    <span class="metric-label">Mem</span>
                                    <ProgressBar
                                        :value="node.memoryPercent"
                                        :showValue="false"
                                        class="metric-bar"
                                        :class="barLevelClass(node.memoryPercent)"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </template>
            </Card>

            <Card v-if="topPods.length > 0">
                <template #title>
                    <span class="section-card-title">Top Pods (CPU)</span>
                </template>
                <template #content>
                    <DataTable :value="topPods" size="small" dataKey="name">
                        <Column field="namespace" header="Namespace" />
                        <Column field="name" header="Pod" />
                        <Column field="cpu" header="CPU" />
                        <Column field="memory" header="Memory" />
                    </DataTable>
                </template>
            </Card>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue';
import { globalStore } from '../../store/store';
import Card from 'primevue/card';
import Button from 'primevue/button';
import ProgressBar from 'primevue/progressbar';
import Tag from 'primevue/tag';
import type { ClusterStats } from '@src/types/stats.type';
import type { NodeMetricItem, PodMetricItem } from '@common/rpcTypes';
import { useRouter } from 'vue-router';
import { rpcCall } from '@src/services/rpcClient';
import ClusterTriageFeed from './ClusterTriageFeed.vue';

defineProps({
    timelineVisible: {
        type: Boolean,
        default: true,
    },
});

const emit = defineEmits<{
    (e: 'navigate', view: string): void;
    (e: 'toggle-timeline'): void;
}>();

const contextName = ref('');
const namespace = ref<string | null>(null);
const loadingStats = ref(false);
const lastUpdatedLabel = ref('');
let pollingInterval: ReturnType<typeof setInterval> | null = null;

const getCurrentContext = () => globalStore.context || '';

const isArgoCDPresent = ref(false);
const router = useRouter();

const manageArgoCD = () => {
    router.push({ name: 'argocdoverview' });
};

const stats = ref<ClusterStats>({
    pods: { total: 0, running: 0, failed: 0, pending: 0, data: { failed: [], pending: [] } },
    nodes: { total: 0, ready: 0, notReady: 0 },
    deployments: { total: 0, ready: 0, failed: 0 },
    services: { total: 0 },
    issues: [],
});

const nodeMetrics = ref<NodeMetricItem[]>([]);
const podMetrics = ref<PodMetricItem[]>([]);
const metricsUnavailable = ref(false);

const criticalIssueCount = computed(
    () => stats.value.issues.filter((i) => i.severity === 'critical').length
);
const warningIssueCount = computed(
    () => stats.value.issues.filter((i) => i.severity === 'warning').length
);
const overallHealth = computed(() => {
    if (criticalIssueCount.value > 0) return 'critical';
    if (warningIssueCount.value > 0) return 'warning';
    return 'healthy';
});

const topPods = computed(() =>
    [...podMetrics.value]
        .sort((a, b) => b.cpuMillicores - a.cpuMillicores)
        .slice(0, 5)
);

const barLevelClass = (pct: number) => {
    if (pct >= 85) return 'bar-critical';
    if (pct >= 70) return 'bar-warning';
    return 'bar-normal';
};

const formatUpdatedTime = () => {
    const now = new Date();
    return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

const fetchStats = async () => {
    loadingStats.value = true;
    try {
        const res = (await rpcCall('kube.getClusterStats', {
            context: getCurrentContext(),
        })) as ClusterStats;
        stats.value = {
            ...res,
            issues: Array.isArray(res?.issues) ? res.issues : [],
        };
        lastUpdatedLabel.value = formatUpdatedTime();
    } catch (err) {
        console.error('Failed to fetch cluster stats:', err);
    } finally {
        loadingStats.value = false;
    }
};

const refreshAll = () => {
    void fetchStats();
    void fetchMetrics();
};

const fetchMetrics = async () => {
    try {
        const ctx = getCurrentContext();
        const [nodes, pods] = await Promise.all([
            rpcCall('kube.getNodeMetrics', { context: ctx }),
            rpcCall('kube.getPodMetrics', { context: ctx }),
        ]);
        nodeMetrics.value = nodes || [];
        podMetrics.value = pods || [];
        metricsUnavailable.value = false;
    } catch (_err) {
        metricsUnavailable.value = true;
        nodeMetrics.value = [];
        podMetrics.value = [];
    }
};

const getArgoCDStatus = async () => {
    try {
        isArgoCDPresent.value = await rpcCall('kube.checkArgoCDInstalled', { context: getCurrentContext() });
    } catch (err) {
        console.error('Failed to check ArgoCD status:', err);
    }
};

onMounted(() => {
    contextName.value = globalStore.context || '';
    namespace.value = globalStore.namespace;

    fetchStats();
    fetchMetrics();
    getArgoCDStatus();

    pollingInterval = setInterval(() => {
        fetchStats();
        fetchMetrics();
    }, 30000);
});

onUnmounted(() => {
    if (pollingInterval) clearInterval(pollingInterval);
});
</script>

<style scoped>
.cluster-overview {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    padding: 0.85rem 1rem 1.25rem;
}

.overview-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.65rem;
    padding-bottom: 0.6rem;
    border-bottom: 1px solid var(--surface-border);
}

.header-left {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
    min-width: 0;
}

.health-dot {
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 999px;
    flex-shrink: 0;
}

.health-dot.health-healthy {
    background-color: var(--green-500, #22c55e);
}

.health-dot.health-warning {
    background-color: var(--orange-500, #f59e0b);
}

.health-dot.health-critical {
    background-color: var(--red-500, #ef4444);
}

.context-title {
    font-size: 1rem;
    font-weight: 700;
    word-break: break-word;
}

.updated-meta {
    font-size: 0.78rem;
    color: var(--text-color-secondary);
}

.header-actions {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
}

.kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 0.65rem;
}

.kpi-tile {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 0.9rem;
    border-radius: 8px;
    border: 1px solid var(--surface-border);
    background-color: var(--surface-card);
}

.kpi-tile.clickable {
    cursor: pointer;
    transition: border-color 0.15s ease, transform 0.12s ease;
}

.kpi-tile.clickable:hover {
    border-color: var(--primary-color);
    transform: translateY(-1px);
}

.kpi-icon-wrap {
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: rgba(255, 255, 255, 0.05);
    flex-shrink: 0;
}

.kpi-icon {
    font-size: 1.1rem;
    color: var(--primary-color);
}

.kpi-body {
    min-width: 0;
}

.kpi-label {
    font-size: 0.72rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-color-secondary);
}

.kpi-value {
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.25;
}

.kpi-total {
    font-size: 0.9rem;
    font-weight: 500;
    color: var(--text-color-secondary);
}

.kpi-meta {
    display: flex;
    gap: 0.45rem;
    font-size: 0.76rem;
    margin-top: 0.1rem;
}

.metrics-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.55rem 0.85rem;
    border-radius: 8px;
    border: 1px solid var(--surface-border);
    background-color: var(--surface-card);
    color: var(--text-color-secondary);
    font-size: 0.83rem;
}

.metrics-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 0.75rem;
}

.section-card-title {
    font-size: 0.95rem;
    font-weight: 600;
}

.node-metrics-list {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
}

.node-metric-item {
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--surface-border);
    border-radius: 6px;
}

.node-metric-header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-bottom: 0.4rem;
    font-size: 0.85rem;
}

.node-metric-values {
    font-size: 0.76rem;
    color: var(--text-color-secondary);
}

.metric-bars {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
}

.metric-bar-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.metric-label {
    width: 2.3rem;
    font-size: 0.74rem;
    color: var(--text-color-secondary);
}

.metric-bar {
    height: 7px;
    flex: 1;
}

.metric-bar.bar-warning :deep(.p-progressbar-value) {
    background-color: var(--orange-500, #f59e0b);
}

.metric-bar.bar-critical :deep(.p-progressbar-value) {
    background-color: var(--red-500, #ef4444);
}

.text-muted {
    color: var(--text-color-secondary);
}

.text-danger {
    color: var(--red-500, #ef4444);
}

.text-warn {
    color: var(--orange-500, #f59e0b);
}
</style>

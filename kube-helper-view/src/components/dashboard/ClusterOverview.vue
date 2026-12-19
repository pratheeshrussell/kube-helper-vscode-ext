<template>
    <div class="cluster-overview">
        <Card>
            <template #title>Cluster Info</template>
            <template #content>
                <div class="info-row">
                    <strong>Context:</strong>
                    <span>{{ contextName }}</span>
                </div>
            </template>
        </Card>

        <div v-if="isArgoCDPresent" class="argocd-section">
            <Button label="ArgoCD Resources" size="small" icon="pi pi-external-link" @click="manageArgoCD" />
        </div>

        <Card>
            <template #title>Cluster Status</template>
            <template #content>
                <div class="stats-list">
                    <!-- PODS -->
                    <div class="stat-item clickable" @click="emit('navigate', 'pods')">
                        <div class="stat-left">
                            <i class="pi pi-box stat-icon"></i>
                            <span class="stat-label">Pods</span>
                        </div>
                        <div class="stat-right">
                            <div class="stat-main-value">{{ stats.pods.running }} / {{ stats.pods.total }}</div>
                            <div class="stat-sub-texts" v-if="stats.pods.failed > 0 || stats.pods.pending > 0">
                                <span class="text-danger" v-if="stats.pods.failed > 0">{{ stats.pods.failed }} Failed</span>
                                <span class="text-warn" v-if="stats.pods.pending > 0">{{ stats.pods.pending }} Pending</span>
                            </div>
                        </div>
                    </div>

                    <!-- NODES -->
                    <div class="stat-item clickable" @click="emit('navigate', 'nodes')">
                        <div class="stat-left">
                            <i class="pi pi-server stat-icon"></i>
                            <span class="stat-label">Nodes</span>
                        </div>
                        <div class="stat-right">
                            <div class="stat-main-value">{{ stats.nodes.ready }} / {{ stats.nodes.total }}</div>
                            <div class="stat-sub-texts" v-if="stats.nodes.notReady > 0">
                                <span class="text-danger">{{ stats.nodes.notReady }} Not Ready</span>
                            </div>
                        </div>
                    </div>

                    <!-- DEPLOYMENTS -->
                    <div class="stat-item">
                        <div class="stat-left">
                            <i class="pi pi-sitemap stat-icon"></i>
                            <span class="stat-label">Deployments</span>
                        </div>
                        <div class="stat-right">
                            <div class="stat-main-value">{{ stats.deployments.ready }} / {{ stats.deployments.total }}</div>
                            <div class="stat-sub-texts" v-if="stats.deployments.failed > 0">
                                <span class="text-danger">{{ stats.deployments.failed }} Not Ready</span>
                            </div>
                        </div>
                    </div>

                    <!-- SERVICES -->
                    <div class="stat-item">
                        <div class="stat-left">
                            <i class="pi pi-circle stat-icon"></i>
                            <span class="stat-label">Services</span>
                        </div>
                        <div class="stat-right">
                            <div class="stat-main-value">{{ stats.services.total }}</div>
                        </div>
                    </div>
                </div>
            </template>
        </Card>

        <ClusterTriageFeed
            :issues="stats.issues"
            :loading="loadingStats"
            @refresh="refreshAll"
        />

        <Card class="mt-3">
            <template #title>Resource Usage (metrics-server)</template>
            <template #content>
                <div v-if="metricsUnavailable" class="text-muted metrics-note">
                    Metrics unavailable (ensure <code>metrics-server</code> is installed in this cluster).
                </div>
                <div v-else>
                    <div v-if="nodeMetrics.length > 0" class="mb-3">
                        <div class="fw-semibold mb-2">Nodes</div>
                        <div v-for="node in nodeMetrics" :key="node.name" class="node-metric-item mb-2 p-2">
                            <div class="d-flex justify-content-between mb-1">
                                <strong>{{ node.name }}</strong>
                                <span class="text-muted">{{ node.cpu }} ({{ node.cpuPercent }}%) · {{ node.memory }} ({{ node.memoryPercent }}%)</span>
                            </div>
                            <div class="metric-bars">
                                <div class="metric-bar-row">
                                    <span class="metric-label">CPU</span>
                                    <ProgressBar :value="node.cpuPercent" :showValue="false" style="height: 8px; flex: 1;" />
                                </div>
                                <div class="metric-bar-row">
                                    <span class="metric-label">Mem</span>
                                    <ProgressBar :value="node.memoryPercent" :showValue="false" style="height: 8px; flex: 1;" />
                                </div>
                            </div>
                        </div>
                    </div>

                    <div v-if="topPods.length > 0">
                        <div class="fw-semibold mb-2">Top Pods (by CPU)</div>
                        <DataTable :value="topPods" size="small" dataKey="name">
                            <Column field="namespace" header="Namespace" />
                            <Column field="name" header="Pod" />
                            <Column field="cpu" header="CPU" />
                            <Column field="memory" header="Memory" />
                        </DataTable>
                    </div>
                </div>
            </template>
        </Card>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue';
import { globalStore } from '../../store/store';
import Card from 'primevue/card';
import Button from 'primevue/button';
import ProgressBar from 'primevue/progressbar';
import type { ClusterStats } from '@src/types/stats.type';
import type { NodeMetricItem, PodMetricItem } from '@common/rpcTypes';
import { useRouter } from 'vue-router';
import { rpcCall } from '@src/services/rpcClient';
import ClusterTriageFeed from './ClusterTriageFeed.vue';

const emit = defineEmits<{
    (e: 'navigate', view: string): void;
}>();

const contextName = ref('');
const namespace = ref<string | null>(null);
const loadingStats = ref(false);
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

const topPods = computed(() =>
    [...podMetrics.value]
        .sort((a, b) => b.cpuMillicores - a.cpuMillicores)
        .slice(0, 5)
);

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
    padding: 1rem;
    height: 100%;
    overflow-y: auto;
}

.argocd-section {
    margin-bottom: 10px;
    display: flex;
    justify-content: end;
    align-items: flex-end;
}

.info-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.5rem 0;
}

.stats-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
}

.stat-item {
    padding: 0.75rem 1.25rem;
    background-color: var(--surface-card);
    border: 1px solid var(--surface-border);
    border-radius: 8px;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
}

.stat-item.clickable {
    cursor: pointer;
    transition: border-color 0.15s ease;
}

.stat-item.clickable:hover {
    border-color: var(--primary-color);
}

.stat-left {
    display: flex;
    align-items: center;
    gap: 0.75rem;
}

.stat-right {
    display: flex;
    align-items: center;
    gap: 1rem;
}

.stat-main-value {
    font-weight: bold;
    font-size: 1.1rem;
}

.stat-sub-texts {
    display: flex;
    gap: 0.5rem;
    font-size: 0.8rem;
}

.stat-icon {
    font-size: 1.25rem;
    color: var(--primary-color);
}

.stat-label {
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--text-color-secondary);
    text-transform: uppercase;
}

.node-metric-item {
    border: 1px solid var(--surface-border);
    border-radius: 6px;
}

.metric-bars {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
}

.metric-bar-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.metric-label {
    width: 2.5rem;
    font-size: 0.8rem;
    color: var(--text-color-secondary);
}

.metrics-note {
    font-size: 0.9rem;
}

.text-danger {
    color: var(--red-500);
}

.text-warn {
    color: var(--orange-500);
}

.text-success {
    color: var(--green-500);
}
</style>

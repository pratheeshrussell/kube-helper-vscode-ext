<template>
    <div class="app-overview" v-if="!isAppName">
        <div>Unable to load application details</div>
    </div>
    <div class="app-overview" v-if="isAppName">
        <div class="d-flex flex-row-reverse p-2 app-options">
            <div class="d-flex align-items-center mx-2">
                <Button label="Sync" icon="pi pi-sync" severity="info" size="small" @click="syncApp" />
            </div>
            <div class="d-flex align-items-center mx-2">
                <Button label="Refresh" icon="pi pi-refresh" severity="secondary" size="small"
                    @click="refreshApp(false)" />
            </div>
            <div class="d-flex align-items-center mx-2">
                <Button label="Hard Refresh" icon="pi pi-bolt" severity="warn" size="small" @click="refreshApp(true)" />
            </div>
            <EditResource resourceType="application" :resourceName="appName" buttonText="Edit App" />
            <DeleteResource resourceType="application" :resourceName="appName" @deleted="handleAppDelete" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="overview">Overview</Tab>
                <Tab value="graph">Resource Tree</Tab>
                <Tab value="resources">Resources</Tab>
                <Tab value="history">History</Tab>
                <Tab value="describe">Describe</Tab>
            </TabList>
            <TabPanels>
                <!-- Overview Tab -->
                <TabPanel value="overview">
                    <div class="overview-grid" v-if="appDetails">
                        <div class="card-row mb-3">
                            <Card class="status-card">
                                <template #title>Sync Status</template>
                                <template #content>
                                    <div class="status-item">
                                        <Tag :value="appDetails.status?.sync?.status || 'Unknown'"
                                            :severity="getSyncSeverity(appDetails.status?.sync?.status || '')" />
                                    </div>
                                    <div class="status-item mt-2">
                                        <strong>Revision:</strong> {{ appDetails.status?.sync?.revision || '-' }}
                                    </div>
                                </template>
                            </Card>

                            <Card class="status-card">
                                <template #title>Health Status</template>
                                <template #content>
                                    <div class="status-item">
                                        <Tag :value="appDetails.status?.health?.status || 'Unknown'"
                                            :severity="getHealthSeverity(appDetails.status?.health?.status || '')" />
                                    </div>
                                    <div class="status-item mt-2">
                                        <small>{{ appDetails.status?.health?.message || '-' }}</small>
                                    </div>
                                </template>
                            </Card>
                        </div>

                        <div class="card-row mb-3">
                            <Card class="info-card">
                                <template #title>Source</template>
                                <template #content>
                                    <div class="info-line"><strong>Repo:</strong> {{ appDetails.spec?.source?.repoURL || '-' }}</div>
                                    <div class="info-line"><strong>Path:</strong> {{ appDetails.spec?.source?.path || '-' }}</div>
                                    <div class="info-line"><strong>Target Rev:</strong> {{ appDetails.spec?.source?.targetRevision || 'HEAD' }}</div>
                                </template>
                            </Card>

                            <Card class="info-card">
                                <template #title>Destination</template>
                                <template #content>
                                    <div class="info-line"><strong>Server:</strong> {{ appDetails.spec?.destination?.server || appDetails.spec?.destination?.name || '-' }}</div>
                                    <div class="info-line"><strong>Namespace:</strong> {{ appDetails.spec?.destination?.namespace || '-' }}</div>
                                </template>
                            </Card>
                        </div>

                        <Card class="mb-3" v-if="appDetails.status?.operationState">
                            <template #title>Last Operation State</template>
                            <template #content>
                                <div class="info-line">
                                    <strong>Phase:</strong>
                                    <Tag :value="appDetails.status.operationState.phase"
                                        :severity="appDetails.status.operationState.phase === 'Succeeded' ? 'success' : 'danger'" />
                                </div>
                                <div class="info-line mt-2"><strong>Message:</strong> {{ appDetails.status.operationState.message || '-' }}</div>
                                <div class="info-line"><strong>Finished At:</strong> {{ appDetails.status.operationState.finishedAt || '-' }}</div>
                            </template>
                        </Card>

                        <Card v-if="appDetails.status?.conditions && appDetails.status.conditions.length > 0">
                            <template #title>Conditions</template>
                            <template #content>
                                <div v-for="(cond, idx) in appDetails.status.conditions" :key="idx"
                                    class="condition-item mb-2 p-2 border-round surface-border border-1">
                                    <strong>{{ cond.type }}</strong>: {{ cond.message }}
                                </div>
                            </template>
                        </Card>
                    </div>
                    <div v-else class="p-3">
                        <i class="pi pi-spin pi-spinner" style="font-size: 2rem"></i> Loading details...
                    </div>
                </TabPanel>

                <!-- Dedicated Resource Tree Graph Tab -->
                <TabPanel value="graph">
                    <ArgoResourceTree :app-details="appDetails" :active="value === 'graph'" />
                </TabPanel>

                <!-- Resources Table Tab -->
                <TabPanel value="resources">
                    <div v-if="appDetails?.status?.resources">
                        <DataTable :value="appDetails.status.resources" :paginator="true" :rows="10" dataKey="name">
                            <template #empty> No managed resources found. </template>
                            <Column field="kind" header="Kind" style="min-width: 10rem"></Column>
                            <Column field="name" header="Name" style="min-width: 12rem">
                                <template #body="{ data }">
                                    <Button v-if="NAVIGABLE_KINDS[data.kind]" :label="data.name" variant="link" @click="gotoResourceDetails(data)" class="p-0 text-left" />
                                    <span v-else>{{ data.name }}</span>
                                </template>
                            </Column>
                            <Column field="namespace" header="Namespace"></Column>
                            <Column field="status" header="Sync Status">
                                <template #body="{ data }">
                                    <Tag v-if="data.status" :value="data.status" :severity="getSyncSeverity(data.status)" />
                                    <span v-else>-</span>
                                </template>
                            </Column>
                            <Column field="health" header="Health">
                                <template #body="{ data }">
                                    <Tag v-if="data.health?.status" :value="data.health.status" :severity="getHealthSeverity(data.health.status)" />
                                    <span v-else>-</span>
                                </template>
                            </Column>
                            <Column header="Actions" style="min-width: 11rem">
                                <template #body="{ data }">
                                    <div class="d-flex gap-2">
                                        <Button
                                            icon="pi pi-arrows-h"
                                            size="small"
                                            outlined
                                            v-tooltip.top="'Diff Argo Status vs Live YAML'"
                                            @click="diffManagedResource(data)"
                                        />
                                        <Button
                                            icon="pi pi-pencil"
                                            size="small"
                                            outlined
                                            v-tooltip.top="'Edit Live YAML'"
                                            @click="editManagedResource(data)"
                                        />
                                    </div>
                                </template>
                            </Column>
                        </DataTable>
                    </div>
                    <div v-else class="p-3">
                        No resources reported.
                    </div>
                </TabPanel>

                <!-- History Tab -->
                <TabPanel value="history">
                    <div v-if="appDetails?.status?.history">
                        <DataTable :value="appDetails.status.history" :paginator="true" :rows="10" dataKey="id">
                            <template #empty> No sync history found. </template>
                            <Column field="id" header="ID"></Column>
                            <Column field="revision" header="Revision">
                                <template #body="{ data }">
                                    <span v-tooltip.top="data.revision">{{ formatRevision(data.revision) }}</span>
                                </template>
                            </Column>
                            <Column field="deployedAt" header="Deployed At">
                                <template #body="{ data }">
                                    {{ formatTimeAgo(data.deployedAt) }}
                                </template>
                            </Column>
                            <Column field="source" header="Source">
                                <template #body="{ data }">
                                    {{ data.source?.repoURL || '-' }}
                                </template>
                            </Column>
                            <Column field="pathOrChart" header="Path / Chart">
                                <template #body="{ data }">
                                    {{ data.source?.path || data.source?.chart || '-' }}
                                </template>
                            </Column>
                            <Column header="Actions" style="min-width: 8rem">
                                <template #body="{ data }">
                                    <Button
                                        label="Rollback"
                                        icon="pi pi-history"
                                        size="small"
                                        severity="warn"
                                        outlined
                                        @click="promptRollback(data.revision)"
                                    />
                                </template>
                            </Column>
                        </DataTable>
                    </div>
                    <div v-else class="p-3">
                        No sync history available.
                    </div>
                </TabPanel>

                <!-- Describe Tab -->
                <TabPanel value="describe">
                    <DescribeViewer resourceType="application" :resourceName="appName" />
                </TabPanel>
            </TabPanels>
        </Tabs>

        <Dialog
            v-model:visible="rollbackDialogVisible"
            modal
            header="Confirm ArgoCD Rollback"
            :style="{ width: '26rem' }"
        >
            <p class="m-0">
                Roll back <strong>{{ appName }}</strong> to revision
                <strong>{{ formatRevision(rollbackRevision || '') }}</strong>?
            </p>
            <template #footer>
                <Button label="Cancel" text severity="secondary" @click="rollbackDialogVisible = false" />
                <Button label="Rollback" severity="warn" icon="pi pi-history" :loading="rollingBack" @click="confirmRollback" />
            </template>
        </Dialog>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { globalStore } from '../../store/store';
import { useRoute, useRouter } from 'vue-router';
import DescribeViewer from '../common/DescribeViewer.vue';
import EditResource from '../common/EditResource.vue';
import DeleteResource from '../common/DeleteResource.vue';
import ArgoResourceTree from './ArgoResourceTree.vue';
import type { ArgoApplication, ArgoManagedResource } from '@src/types/argoApp.type';
import TimeAgo from 'javascript-time-ago';
import Card from 'primevue/card';
import Tag from 'primevue/tag';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tabs from 'primevue/tabs';
import TabList from 'primevue/tablist';
import Tab from 'primevue/tab';
import TabPanels from 'primevue/tabpanels';
import TabPanel from 'primevue/tabpanel';
import { useToast } from 'primevue/usetoast';
import { rpcCall } from '@src/services/rpcClient';

const route = useRoute();
const router = useRouter();
const toast = useToast();

const appName = ref('');
const argoNamespace = ref('');
const isAppName = ref(false);
const value = ref('overview');
const appDetails = ref<ArgoApplication | null>(null);
const rollbackDialogVisible = ref(false);
const rollbackRevision = ref<string | null>(null);
const rollingBack = ref(false);

onMounted(() => {
    const appname = route.params.appname;

    if (appname !== null && typeof appname === 'string') {
        appName.value = appname;
        isAppName.value = true;
        argoNamespace.value = globalStore.namespace || '';
        fetchAppDetails();
    }
});

const fetchAppDetails = async () => {
    try {
        appDetails.value = (await rpcCall('kube.getResource', {
            resourceType: 'application',
            name: appName.value,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined
        })) as ArgoApplication;
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to load ArgoCD application',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};

const syncApp = async () => {
    try {
        await rpcCall('kube.patchResource', {
            resourceType: 'application',
            name: appName.value,
            namespace: argoNamespace.value || 'argocd',
            context: globalStore.context ?? undefined,
            patchType: 'merge',
            patch: JSON.stringify({
                operation: {
                    initiatedBy: { username: 'kube-helper' },
                    sync: { syncStrategy: { hook: {} } }
                }
            })
        });
        toast.add({
            severity: 'success',
            summary: 'Sync initiated',
            detail: `Application ${appName.value} sync triggered`,
            life: 3000
        });
        fetchAppDetails();
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Sync failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};

const refreshApp = async (hard: boolean) => {
    try {
        await rpcCall('kube.annotateResource', {
            resourceType: 'application',
            name: appName.value,
            namespace: argoNamespace.value || 'argocd',
            context: globalStore.context ?? undefined,
            annotations: {
                'argocd.argoproj.io/refresh': hard ? 'hard' : 'normal'
            },
            overwrite: true
        });
        toast.add({
            severity: 'success',
            summary: hard ? 'Hard refresh triggered' : 'Refresh triggered',
            detail: `Application ${appName.value} refreshed`,
            life: 3000
        });
        fetchAppDetails();
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Refresh failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};

const handleAppDelete = () => {
    router.back();
};

const promptRollback = (revision?: string) => {
    if (!revision) return;
    rollbackRevision.value = revision;
    rollbackDialogVisible.value = true;
};

const confirmRollback = async () => {
    if (!rollbackRevision.value) return;
    rollingBack.value = true;
    try {
        await rpcCall('kube.patchResource', {
            resourceType: 'application',
            name: appName.value,
            namespace: argoNamespace.value || 'argocd',
            context: globalStore.context ?? undefined,
            patchType: 'merge',
            patch: JSON.stringify({
                operation: {
                    initiatedBy: { username: 'kube-helper' },
                    sync: { revision: rollbackRevision.value }
                }
            })
        });
        toast.add({
            severity: 'success',
            summary: 'Rollback triggered',
            detail: `${appName.value} syncing to revision ${formatRevision(rollbackRevision.value)}`,
            life: 3000
        });
        rollbackDialogVisible.value = false;
        fetchAppDetails();
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Rollback failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    } finally {
        rollingBack.value = false;
    }
};

const diffManagedResource = async (resource: ArgoManagedResource) => {
    if (!resource.kind || !resource.name) return;
    try {
        const liveYaml = await rpcCall('kube.getResource', {
            resourceType: resource.kind.toLowerCase(),
            name: resource.name,
            namespace: resource.namespace || undefined,
            context: globalStore.context ?? undefined,
            output: 'yaml'
        });
        const argoReported = JSON.stringify(
            {
                kind: resource.kind,
                name: resource.name,
                namespace: resource.namespace,
                group: resource.group,
                version: resource.version,
                syncStatus: resource.status,
                health: resource.health,
                requiresPruning: resource.requiresPruning,
            },
            null,
            2
        );
        await rpcCall('ui.openDiff', {
            title: `ArgoCD Inspect: ${resource.kind}/${resource.name}`,
            leftLabel: `${resource.name}-argo-reported`,
            rightLabel: `${resource.name}-live`,
            leftContent: argoReported,
            rightContent: typeof liveYaml === 'string' ? liveYaml : JSON.stringify(liveYaml, null, 2),
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to inspect live resource',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};

const editManagedResource = async (resource: ArgoManagedResource) => {
    if (!resource.kind || !resource.name) return;
    try {
        await rpcCall('ui.openResourceEditor', {
            resourceType: resource.kind.toLowerCase(),
            name: resource.name,
            namespace: resource.namespace || undefined,
            context: globalStore.context ?? undefined,
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to open YAML editor',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};

const getSyncSeverity = (status: string): string => {
    switch (status) {
        case 'Synced': return 'success';
        case 'OutOfSync': return 'warn';
        case 'Unknown': return 'secondary';
        default: return 'info';
    }
};

const getHealthSeverity = (status: string): string => {
    switch (status) {
        case 'Healthy': return 'success';
        case 'Progressing': return 'info';
        case 'Degraded': return 'danger';
        case 'Suspended': return 'warn';
        case 'Missing': return 'danger';
        case 'Unknown': return 'secondary';
        default: return 'info';
    }
};

const NAVIGABLE_KINDS: Record<string, { routeName: string; paramKey: string }> = {
    'Pod':                { routeName: 'podoverview',             paramKey: 'podname' },
    'Deployment':         { routeName: 'deploymentoverview',      paramKey: 'depname' },
    'Service':            { routeName: 'svcoverview',             paramKey: 'svcname' },
    'ConfigMap':          { routeName: 'configmapoverview',       paramKey: 'cmname' },
    'Secret':             { routeName: 'secretoverview',          paramKey: 'secretname' },
    'Ingress':            { routeName: 'ingressoverview',         paramKey: 'ingressname' },
    'ReplicaSet':         { routeName: 'replsetoverview',         paramKey: 'rsname' },
    'Node':               { routeName: 'nodeoverview',            paramKey: 'nodename' },
    'ServiceAccount':     { routeName: 'saoverview',              paramKey: 'saname' },
    'Role':               { routeName: 'roleoverview',            paramKey: 'rolename' },
    'RoleBinding':        { routeName: 'rolebindoverview',        paramKey: 'rolebindname' },
    'ClusterRole':        { routeName: 'clusterRoleoverview',     paramKey: 'crname' },
    'ClusterRoleBinding': { routeName: 'clusterRoleBindoverview', paramKey: 'crbname' },
};

const gotoResourceDetails = (resource: ArgoManagedResource) => {
    if (!resource.kind || !resource.name) return;

    const routeConfig = NAVIGABLE_KINDS[resource.kind];
    if (routeConfig) {
        if (resource.namespace) {
            globalStore.setNamespace(resource.namespace);
        }
        router.push({ name: routeConfig.routeName, params: { [routeConfig.paramKey]: resource.name } });
    }
};

const timeAgo = new TimeAgo('en-US');
const formatTimeAgo = (timestamp?: string) => {
    if (!timestamp) return '-';
    return timeAgo.format(new Date(timestamp));
};

const formatRevision = (revision?: string) => {
    if (!revision) return '-';
    return revision.length > 7 ? revision.substring(0, 7) : revision;
};
</script>

<style scoped>
.app-options {
    background-color: var(--p-surface-900);
}

.overview-grid {
    display: flex;
    flex-direction: column;
    padding: 1rem;
}

.card-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 1rem;
}

.info-line {
    margin-bottom: 0.5rem;
}
</style>

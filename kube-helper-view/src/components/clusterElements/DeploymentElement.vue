<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useToast } from 'primevue/usetoast';
import DescribeViewer from '../common/DescribeViewer.vue';
import LogViewer from '../common/LogViewer.vue';
import EventList from '../common/EventList.vue';
import EditResource from '../common/EditResource.vue';
import DeleteResource from '../common/DeleteResource.vue';
import DiagnoseResource from '../common/DiagnoseResource.vue';
import PortForward from '../common/PortForward.vue';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';
import { useRbacCheck } from '@src/composables/useRbacCheck';

const route = useRoute();
const router = useRouter();
const toast = useToast();

const depName = ref('');
const value = ref(typeof route.query.tab === 'string' && route.query.tab ? route.query.tab : '0');
const isDepName = ref(false);

const isScaleDialogVisible = ref(false);
const loadingReplicas = ref(false);
const scaling = ref(false);
const currentReplicas = ref<number | null>(null);
const readyReplicas = ref<number | null>(null);
const targetReplicas = ref<number>(1);

const isRestartDialogVisible = ref(false);
const restarting = ref(false);

const { allowed: canScale } = useRbacCheck('patch', 'deployments/scale', true);
const { allowed: canRestart } = useRbacCheck('patch', 'deployments', true);

watch(
    () => route.params.depname,
    (depname) => {
        if (depname !== null && typeof depname === 'string' && depname.length > 0) {
            depName.value = depname;
            isDepName.value = true;
        } else {
            depName.value = '';
            isDepName.value = false;
        }
    },
    { immediate: true }
);

watch(
    () => route.query.tab,
    (tab) => {
        if (typeof tab === 'string' && tab) {
            value.value = tab;
        }
    }
);

const openScaleDialog = async () => {
    isScaleDialogVisible.value = true;
    loadingReplicas.value = true;
    currentReplicas.value = null;
    readyReplicas.value = null;
    try {
        const res = await rpcCall('kube.getResource', {
            resourceType: 'deployment',
            name: depName.value,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
            output: 'json',
        });
        const specReplicas =
            typeof res?.spec?.replicas === 'number' ? res.spec.replicas : 1;
        const statusReady =
            typeof res?.status?.readyReplicas === 'number' ? res.status.readyReplicas : 0;
        currentReplicas.value = specReplicas;
        readyReplicas.value = statusReady;
        targetReplicas.value = specReplicas;
    } catch (_err) {
        targetReplicas.value = 1;
    } finally {
        loadingReplicas.value = false;
    }
};

const confirmScale = async () => {
    if (targetReplicas.value === null || targetReplicas.value < 0) {
        return;
    }
    scaling.value = true;
    try {
        const replicas = Math.floor(targetReplicas.value);
        await rpcCall('kube.scaleWorkload', {
            resourceType: 'deployment',
            name: depName.value,
            replicas,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
        });
        isScaleDialogVisible.value = false;
        toast.add({
            severity: 'success',
            summary: 'Deployment scaled',
            detail: `deployment/${depName.value} scaled to ${replicas} replica(s)`,
            life: 3000,
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Scale failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        scaling.value = false;
    }
};

const confirmRestart = async () => {
    restarting.value = true;
    try {
        await rpcCall('kube.rolloutRestart', {
            resourceType: 'deployment',
            name: depName.value,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
        });
        isRestartDialogVisible.value = false;
        toast.add({
            severity: 'success',
            summary: 'Rollout restart triggered',
            detail: `deployment/${depName.value} is restarting`,
            life: 3000,
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Restart failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        restarting.value = false;
    }
};

const handleDepDelete = () => {
    router.back();
};
</script>

<template>
    <div class="dep-over-view" v-if="!isDepName">
        <div>Unable to load deployment details</div>
    </div>
    <div class="dep-over-view" v-if="isDepName">
        <div class="d-flex flex-row-reverse flex-wrap align-items-center p-2 dep-options">
            <DiagnoseResource resourceType="deployment" :resourceName="depName" displayKind="Deployment" />
            <div class="d-flex align-items-center mx-2">
                <Button
                    icon="pi pi-sliders-h"
                    label="Scale"
                    severity="secondary"
                    size="small"
                    aria-label="Scale deployment"
                    :disabled="!canScale"
                    v-tooltip.bottom="canScale ? 'Scale replicas' : 'Insufficient RBAC permissions'"
                    @click="openScaleDialog"
                />
            </div>
            <div class="d-flex align-items-center mx-2">
                <Button
                    icon="pi pi-refresh"
                    label="Restart"
                    severity="warn"
                    size="small"
                    aria-label="Rollout restart deployment"
                    :disabled="!canRestart"
                    v-tooltip.bottom="canRestart ? 'Trigger a rolling restart' : 'Insufficient RBAC permissions'"
                    @click="isRestartDialogVisible = true"
                />
            </div>
            <PortForward :target="`deployment/${depName}`" />
            <EditResource resourceType="deployment" :resourceName="depName" buttonText="Edit Depl" />
            <DeleteResource resourceType="deployment" :resourceName="depName" @deleted="handleDepDelete" />
        </div>
        <Tabs v-model:value="value" scrollable>
            <TabList>
                <Tab value="0">Logs</Tab>
                <Tab value="1">Describe</Tab>
                <Tab value="events">Events</Tab>
            </TabList>
            <TabPanels>
                <TabPanel value="0">
                    <LogViewer resourceType="deployment" :resourceName="depName" :allowPrevious="false" />
                </TabPanel>
                <TabPanel value="1">
                    <DescribeViewer resourceType="deployment" :resourceName="depName" />
                </TabPanel>
                <TabPanel value="events">
                    <EventList resourceKind="Deployment" :resourceName="depName" />
                </TabPanel>
            </TabPanels>
        </Tabs>

        <Dialog
            v-model:visible="isScaleDialogVisible"
            modal
            header="Scale Deployment"
            :style="{ width: '26rem' }"
        >
            <div class="scale-dialog-body">
                <p class="m-0 mb-2">
                    Target deployment: <strong>deployment/{{ depName }}</strong>
                    <template v-if="globalStore.namespace">
                        in <strong>{{ globalStore.namespace }}</strong>
                    </template>
                </p>
                <p v-if="loadingReplicas" class="scale-meta">
                    <i class="pi pi-spin pi-spinner" /> Loading current replica count...
                </p>
                <p v-else-if="currentReplicas !== null" class="scale-meta">
                    Current status: <strong>{{ readyReplicas ?? 0 }}</strong> ready / <strong>{{ currentReplicas }}</strong> desired
                </p>
                <div class="scale-input-row">
                    <label for="dep-replicas" class="fw-semibold">Desired Replicas</label>
                    <InputNumber
                        v-model="targetReplicas"
                        inputId="dep-replicas"
                        :min="0"
                        :max="1000"
                        showButtons
                        buttonLayout="horizontal"
                        :disabled="loadingReplicas || scaling"
                    />
                </div>
                <p v-if="!loadingReplicas && targetReplicas === 0" class="scale-zero-warn">
                    <i class="pi pi-exclamation-triangle" />
                    Scaling to 0 will terminate all pods for this deployment.
                </p>
            </div>
            <template #footer>
                <Button
                    label="Cancel"
                    severity="secondary"
                    text
                    :disabled="scaling"
                    @click="isScaleDialogVisible = false"
                />
                <Button
                    label="Scale"
                    icon="pi pi-sliders-h"
                    :loading="scaling"
                    :disabled="loadingReplicas || targetReplicas === null || targetReplicas < 0"
                    @click="confirmScale"
                />
            </template>
        </Dialog>

        <Dialog
            v-model:visible="isRestartDialogVisible"
            modal
            header="Confirm Rollout Restart"
            :style="{ width: '26rem' }"
        >
            <p class="m-0">
                Trigger a rolling restart for <strong>deployment/{{ depName }}</strong>
                <template v-if="globalStore.namespace">
                    in namespace <strong>{{ globalStore.namespace }}</strong>
                </template>?
            </p>
            <p class="restart-subtext mt-2 mb-0">
                This updates the pod template annotation and gradually recreates pods according to the rollout strategy.
            </p>
            <template #footer>
                <Button
                    label="Cancel"
                    severity="secondary"
                    text
                    :disabled="restarting"
                    @click="isRestartDialogVisible = false"
                />
                <Button
                    label="Restart"
                    severity="warn"
                    icon="pi pi-refresh"
                    :loading="restarting"
                    @click="confirmRestart"
                />
            </template>
        </Dialog>
    </div>
</template>

<style scoped>
.dep-options {
    background-color: var(--p-surface-900);
    row-gap: 0.4rem;
}

.scale-dialog-body {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
}

.scale-meta {
    margin: 0;
    font-size: 0.85rem;
    color: var(--p-text-muted-color);
}

.scale-input-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-top: 0.25rem;
}

.scale-zero-warn {
    margin: 0;
    font-size: 0.82rem;
    color: var(--p-amber-400, #fbbf24);
    display: flex;
    align-items: center;
    gap: 0.4rem;
}

.restart-subtext {
    font-size: 0.85rem;
    color: var(--p-text-muted-color);
}
</style>
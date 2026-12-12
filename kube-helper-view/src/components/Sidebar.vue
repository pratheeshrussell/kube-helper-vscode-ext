<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { KClusterConfig, KConfig } from '@apptypes/cluster.type';
import type { PortForwardInfo } from '@common/rpcTypes';
import type { MenuItem } from 'primevue/menuitem';
import Menu from 'primevue/menu';
import Button from 'primevue/button';
import Tag from 'primevue/tag';
import { useToast } from 'primevue/usetoast';
import { rpcCall, usePushEvent } from '@src/services/rpcClient';

const toast = useToast();
const kubeConfig = ref<null | KConfig>(null);
const kubeContexts = ref<null | KClusterConfig[]>(null);
const portForwards = ref<PortForwardInfo[]>([]);

const isError = ref(false);

const applyConfig = (configDetails: KConfig | null | undefined) => {
    if (configDetails?.clusters?.length) {
        const contextDetails: KClusterConfig[] = [];
        configDetails.contexts.forEach(ctx => {
            const clusterName = ctx.context.cluster;
            const cluster = configDetails.clusters.find(c => c.name === clusterName);
            contextDetails.push({
                clusterName: clusterName,
                server: cluster?.cluster?.server,
                contextName: ctx.name,
                user: ctx.context.user,
                active: ctx.name === configDetails['current-context']
            });
        });
        kubeContexts.value = [...contextDetails];
        kubeConfig.value = configDetails;
    } else {
        kubeConfig.value = null;
        kubeContexts.value = null;
    }
};

const getClusterDetails = async () => {
    try {
        const configDetails = (await rpcCall('kube.getConfig')) as KConfig;
        isError.value = false;
        applyConfig(configDetails);
    } catch (err) {
        isError.value = true;
        console.error('Failed to load kubeconfig:', err);
    }
};

const loadPortForwards = async () => {
    try {
        portForwards.value = await rpcCall('portForward.list');
    } catch (err) {
        console.error('Failed to load port forwards:', err);
    }
};

const openPortForwardBrowser = async (localPort: number) => {
    await rpcCall('portForward.openBrowser', { localPort });
};

const copyPortForwardUrl = async (localPort: number) => {
    const url = `http://localhost:${localPort}`;
    await navigator.clipboard.writeText(url);
    toast.add({
        severity: 'info',
        summary: 'URL copied',
        detail: url,
        life: 2000
    });
};

const stopPortForward = async (id: string) => {
    await rpcCall('portForward.stop', { id });
};

// Kebab menu refs: one Menu ref per context card, keyed by contextName
const contextMenuRefs = ref<Record<string, InstanceType<typeof Menu> | null>>({});

const setMenuRef = (el: unknown, contextName: string) => {
    contextMenuRefs.value[contextName] = el as InstanceType<typeof Menu> | null;
};

const toggleContextMenu = (event: Event, contextName: string) => {
    contextMenuRefs.value[contextName]?.toggle(event);
};

const buildContextMenuItems = (contextName: string): MenuItem[] => [
    {
        label: 'Set as default',
        icon: 'pi pi-star',
        command: () => setDefaultContext(contextName)
    }
];

const setDefaultContext = async (contextName: string) => {
    try {
        await rpcCall('kube.setDefaultContext', { contextName });
        await getClusterDetails();
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to switch context',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};

usePushEvent('contextsRefreshed', (data) => {
    if (data && data.error) {
        isError.value = true;
        return;
    }
    isError.value = false;
    applyConfig(data as KConfig);
});

usePushEvent('portForwardsChanged', (forwards) => {
    portForwards.value = forwards || [];
});

const showClusterDetails = async (contextName: string, clusterName: string) => {
    try {
        await rpcCall('ui.showClusterDetails', { clusterName, contextName });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to open cluster view',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};

onMounted(() => {
    getClusterDetails();
    loadPortForwards();
});
</script>

<template>
    <div class="sidebar">
        <div v-if="portForwards.length > 0" class="port-forwards-panel mb-3 p-2">
            <div class="fw-bold mb-2 d-flex align-items-center gap-2">
                <i class="pi pi-link" />
                <span>Active Port Forwards ({{ portForwards.length }})</span>
            </div>
            <div v-for="pf in portForwards" :key="pf.id" class="pf-item p-2 mb-2">
                <div class="d-flex justify-content-between align-items-center">
                    <span class="fw-semibold">localhost:{{ pf.localPort }}</span>
                    <Tag :value="pf.status" :severity="pf.status === 'running' ? 'success' : pf.status === 'error' ? 'danger' : 'info'" />
                </div>
                <div class="text-muted pf-target">
                    {{ pf.target }}:{{ pf.remotePort }} ({{ pf.namespace || 'default' }})
                </div>
                <div class="d-flex gap-1 mt-2">
                    <Button
                        icon="pi pi-external-link"
                        size="small"
                        text
                        v-tooltip="'Open in Browser'"
                        @click="openPortForwardBrowser(pf.localPort)"
                    />
                    <Button
                        icon="pi pi-copy"
                        size="small"
                        text
                        severity="secondary"
                        v-tooltip="'Copy URL'"
                        @click="copyPortForwardUrl(pf.localPort)"
                    />
                    <Button
                        icon="pi pi-stop"
                        size="small"
                        text
                        severity="danger"
                        v-tooltip="'Stop'"
                        @click="stopPortForward(pf.id)"
                    />
                </div>
            </div>
        </div>

        <template v-if="isError">
            <div class="error">
                <div>Error fetching cluster details</div>
                <div class="my-2">Is kubectl installed and available in env path?</div>
                <div class="d-flex justify-content-center align-items-center">
                    <Button label="Retry" @click="getClusterDetails" size="small" class="text-nowrap"></Button>
                </div>
            </div>
        </template>
        <template v-else-if="!kubeContexts || kubeContexts.length == 0">
            <div class="no-contexts">No contexts found</div>
        </template>
        <template v-else>
            <DataView :value="kubeContexts" data-key="name" class="dataview-content">
                <template #list="slotProps">
                    <div class="d-flex flex-column">
                        <div v-for="(item, index) in slotProps.items" :key="index">
                            <div class="d-flex flex-column justify-content-between context-element p-2 mb-2"
                                :class="{ 'border-top border-light': index !== 0 }">
                                <div class="d-flex flex-row justify-content-between align-items-center mt-2 mb-1">
                                    <div>
                                        <div class="fs-2 fw-bold">{{ item.clusterName }}</div>
                                    </div>
                                    <div class="d-flex align-items-center gap-1">
                                        <i v-if="item.active"
                                            class="pi pi-star-fill"
                                            v-tooltip="'Default Context'"
                                            style="color: #ffff00" />

                                        <template v-if="!item.active">
                                            <Button
                                                icon="pi pi-ellipsis-v"
                                                severity="secondary"
                                                text
                                                rounded
                                                size="small"
                                                class="kebab-btn"
                                                v-tooltip="'More options'"
                                                :id="`kebab-btn-${item.contextName}`"
                                                @click="toggleContextMenu($event, item.contextName)"
                                            />
                                            <Menu
                                                :ref="(el) => setMenuRef(el, item.contextName)"
                                                :model="buildContextMenuItems(item.contextName)"
                                                popup
                                            />
                                        </template>
                                    </div>
                                </div>
                                <div class="d-flex flex-row-reverse mt-3">
                                    <Button label="View" @click="showClusterDetails(item.contextName, item.clusterName)"
                                        :disabled="item.clusterName === ''" size="small"
                                        class="text-nowrap"></Button>
                                </div>
                            </div>
                        </div>
                    </div>
                </template>
            </DataView>
        </template>

    </div>
</template>

<style scoped>
:deep(.p-dataview-content) {
    background: transparent;
}
.context-element{
    background: var(--p-dataview-content-background);
    border-radius: 0.5rem;
}
.port-forwards-panel {
    background: var(--p-dataview-content-background);
    border-radius: 0.5rem;
}
.pf-item {
    border: 1px solid var(--surface-border, rgba(255, 255, 255, 0.1));
    border-radius: 0.375rem;
}
.pf-target {
    font-size: 0.8rem;
    word-break: break-all;
}
.kebab-btn {
    opacity: 0.6;
    transition: opacity 0.15s ease;
}
.kebab-btn:hover {
    opacity: 1;
}
</style>

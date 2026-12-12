<template>
    <div>
        <div v-if="helmUnavailable" class="p-3 text-muted">
            Helm CLI not available or failed to list releases: {{ helmError }}
        </div>

        <DataTable
            v-else
            :value="releases"
            v-model:filters="filters"
            paginator
            :rows="10"
            dataKey="name"
            :loading="loading"
        >
            <template #header>
                <div class="d-flex justify-content-between">
                    <IconField>
                        <InputIcon>
                            <i class="pi pi-search" />
                        </InputIcon>
                        <InputText v-model="filters['global'].value" placeholder="Search Helm releases" />
                    </IconField>
                    <RefreshData :reloadFunction="fetchReleases" />
                </div>
            </template>

            <template #empty> No Helm releases found. </template>
            <template #loading> Loading Helm releases. Please wait. </template>

            <Column v-if="!isNamespace" field="namespace" header="Namespace" style="min-width: 10rem" />
            <Column field="name" header="Name" style="min-width: 12rem">
                <template #body="{ data }">
                    <Button :label="data.name" variant="link" @click="openRelease(data)" />
                </template>
            </Column>
            <Column field="revision" header="Revision" style="min-width: 7rem" />
            <Column field="status" header="Status" style="min-width: 9rem">
                <template #body="{ data }">
                    <Tag :value="data.status" :severity="data.status === 'deployed' ? 'success' : 'warn'" />
                </template>
            </Column>
            <Column field="chart" header="Chart" style="min-width: 12rem" />
            <Column field="app_version" header="App Version" style="min-width: 9rem" />
            <Column field="updated" header="Updated" style="min-width: 12rem" />
        </DataTable>

        <Drawer
            v-model:visible="drawerVisible"
            position="right"
            :style="{ width: '55vw' }"
        >
            <template #header>
                <div>
                    <h3 class="m-0">{{ selectedRelease?.name }}</h3>
                    <small class="text-muted">{{ selectedRelease?.namespace }} · {{ selectedRelease?.chart }}</small>
                </div>
            </template>

            <Tabs v-model:value="activeTab">
                <TabList>
                    <Tab value="values">Values</Tab>
                    <Tab value="manifest">Manifest</Tab>
                    <Tab value="history">History</Tab>
                </TabList>
                <TabPanels>
                    <TabPanel value="values">
                        <v-ace-editor
                            :value="valuesYaml"
                            readonly
                            lang="yaml"
                            theme="cloud_editor_dark"
                            style="height: 60vh"
                        />
                    </TabPanel>
                    <TabPanel value="manifest">
                        <v-ace-editor
                            :value="manifestYaml"
                            readonly
                            lang="yaml"
                            theme="cloud_editor_dark"
                            style="height: 60vh"
                        />
                    </TabPanel>
                    <TabPanel value="history">
                        <DataTable :value="history" :loading="historyLoading" dataKey="revision">
                            <template #empty> No revision history found. </template>
                            <Column field="revision" header="Rev" />
                            <Column field="status" header="Status">
                                <template #body="{ data }">
                                    <Tag :value="data.status" :severity="data.status === 'deployed' ? 'success' : 'secondary'" />
                                </template>
                            </Column>
                            <Column field="chart" header="Chart" />
                            <Column field="description" header="Description" />
                            <Column field="updated" header="Updated" />
                            <Column header="Actions" style="min-width: 12rem">
                                <template #body="{ data }">
                                    <div class="d-flex gap-2">
                                        <Button
                                            v-if="data.revision > 1"
                                            label="Diff vs Prev"
                                            size="small"
                                            outlined
                                            icon="pi pi-arrows-h"
                                            @click="diffWithPrevious(data.revision)"
                                        />
                                        <Button
                                            label="Rollback"
                                            size="small"
                                            severity="warn"
                                            outlined
                                            icon="pi pi-history"
                                            @click="promptRollback(data.revision)"
                                        />
                                    </div>
                                </template>
                            </Column>
                        </DataTable>
                    </TabPanel>
                </TabPanels>
            </Tabs>
        </Drawer>

        <Dialog
            v-model:visible="rollbackDialogVisible"
            modal
            header="Confirm Helm Rollback"
            :style="{ width: '26rem' }"
        >
            <p class="m-0">
                Roll back <strong>{{ selectedRelease?.name }}</strong> to revision
                <strong>{{ rollbackTargetRevision }}</strong>?
            </p>
            <template #footer>
                <Button label="Cancel" text severity="secondary" @click="rollbackDialogVisible = false" />
                <Button label="Rollback" severity="warn" icon="pi pi-history" :loading="rollingBack" @click="confirmRollback" />
            </template>
        </Dialog>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { FilterMatchMode } from '@primevue/core/api';
import { useToast } from 'primevue/usetoast';
import Drawer from 'primevue/drawer';
import Tag from 'primevue/tag';
import Dialog from 'primevue/dialog';
import { VAceEditor } from 'vue3-ace-editor';
import type { HelmRelease, HelmRevision } from '@common/rpcTypes';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

const toast = useToast();
const loading = ref(true);
const releases = ref<HelmRelease[]>([]);
const helmUnavailable = ref(false);
const helmError = ref('');
const filters = ref({
    global: { value: null as string | null, matchMode: FilterMatchMode.CONTAINS },
});

const isNamespace = computed(() => globalStore.namespace !== null);

const drawerVisible = ref(false);
const activeTab = ref('values');
const selectedRelease = ref<HelmRelease | null>(null);
const valuesYaml = ref('');
const manifestYaml = ref('');
const history = ref<HelmRevision[]>([]);
const historyLoading = ref(false);

const rollbackDialogVisible = ref(false);
const rollbackTargetRevision = ref<number | null>(null);
const rollingBack = ref(false);

const fetchReleases = async () => {
    loading.value = true;
    helmUnavailable.value = false;
    helmError.value = '';
    try {
        releases.value = await rpcCall('helm.list', {
            context: globalStore.context ?? undefined,
            namespace: globalStore.namespace ?? undefined,
        });
    } catch (err) {
        releases.value = [];
        helmUnavailable.value = true;
        helmError.value = err instanceof Error ? err.message : String(err);
    } finally {
        loading.value = false;
    }
};

const loadReleaseDetails = async (release: HelmRelease) => {
    valuesYaml.value = 'Loading values...';
    manifestYaml.value = 'Loading manifest...';
    historyLoading.value = true;

    const params = {
        release: release.name,
        namespace: release.namespace,
        context: globalStore.context ?? undefined,
    };

    try {
        const [vals, man, hist] = await Promise.all([
            rpcCall('helm.values', params),
            rpcCall('helm.manifest', params),
            rpcCall('helm.history', params),
        ]);
        valuesYaml.value = vals || '# No custom values';
        manifestYaml.value = man || '';
        history.value = [...(hist || [])].sort((a, b) => b.revision - a.revision);
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to load Helm release details',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        historyLoading.value = false;
    }
};

const openRelease = (release: HelmRelease) => {
    selectedRelease.value = release;
    activeTab.value = 'values';
    drawerVisible.value = true;
    void loadReleaseDetails(release);
};

const diffWithPrevious = async (revision: number) => {
    if (!selectedRelease.value || revision <= 1) return;
    try {
        await rpcCall('helm.diffRevisions', {
            release: selectedRelease.value.name,
            namespace: selectedRelease.value.namespace,
            context: globalStore.context ?? undefined,
            revA: revision - 1,
            revB: revision,
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to diff revisions',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    }
};

const promptRollback = (revision: number) => {
    rollbackTargetRevision.value = revision;
    rollbackDialogVisible.value = true;
};

const confirmRollback = async () => {
    if (!selectedRelease.value || rollbackTargetRevision.value === null) return;
    rollingBack.value = true;
    try {
        await rpcCall('helm.rollback', {
            release: selectedRelease.value.name,
            namespace: selectedRelease.value.namespace,
            context: globalStore.context ?? undefined,
            revision: rollbackTargetRevision.value,
        });
        toast.add({
            severity: 'success',
            summary: 'Helm rollback succeeded',
            detail: `${selectedRelease.value.name} rolled back to revision ${rollbackTargetRevision.value}`,
            life: 3000,
        });
        rollbackDialogVisible.value = false;
        await Promise.all([fetchReleases(), loadReleaseDetails(selectedRelease.value)]);
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Helm rollback failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        rollingBack.value = false;
    }
};

onMounted(() => {
    fetchReleases();
});
</script>

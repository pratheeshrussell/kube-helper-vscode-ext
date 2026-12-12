<template>
    <Button label="Port fwd" @click="updateDialogState(true)" class="mx-2"
    size="small" icon="pi pi-angle-double-right" aria-label="port forward a resource" />

    <Dialog v-model:visible="isDialogVisible" modal header="Specify the port to forward" :style="{ width: '25rem' }">
        <div class="d-flex align-items-center gap-2 mb-3 m-2">
            <label for="resource-port" class="fw-semibold flex-shrink-0 mx-1">Resource Port</label>
            <InputNumber v-model="resourcePort" id="resource-port" class="mx-2" fluid autocomplete="off" />
        </div>
        <div class="d-flex align-items-center gap-2 mb-3 m-2">
            <label for="host-port" class="fw-semibold flex-shrink-0 mx-1">Local Port</label>
            <InputNumber v-model="hostPort" id="host-port" class="mx-2" fluid autocomplete="off" />
        </div>
        <div class="d-flex justify-content-end gap-2 m-2">
            <Button type="button" class="mx-2" label="Cancel" severity="secondary" @click="updateDialogState(false)"></Button>
            <Button type="button" class="mx-2" label="Forward" @click="acceptDialog"></Button>
        </div>
    </Dialog>

</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useToast } from 'primevue/usetoast';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

const inputprops = defineProps({
    target: {
        type: String,
        required: true
    }
});

const toast = useToast();
const isDialogVisible = ref(false);
const resourcePort = ref(80);
const hostPort = ref(8000);

const updateDialogState = (newState: boolean) => {
    isDialogVisible.value = newState;
};

const acceptDialog = () => {
    isDialogVisible.value = false;
    sendExecCommand();
};

const sendExecCommand = async () => {
    try {
        await rpcCall('portForward.start', {
            target: inputprops.target,
            localPort: hostPort.value,
            remotePort: resourcePort.value,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined
        });
        toast.add({
            severity: 'success',
            summary: 'Port forward started',
            detail: `localhost:${hostPort.value} -> ${inputprops.target}:${resourcePort.value}`,
            life: 3000
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Port forward failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};
</script>

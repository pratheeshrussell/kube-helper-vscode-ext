<template>
    <div class="d-flex align-items-center mx-2">
        <Button
            icon="pi pi-times"
            :label="buttonText"
            severity="danger"
            size="small"
            aria-label="Del Resource"
            :disabled="!canDelete"
            v-tooltip.bottom="canDelete ? undefined : 'Insufficient RBAC permissions'"
            @click="isDialogVisible = true"
        />
    </div>

    <Dialog
        v-model:visible="isDialogVisible"
        modal
        header="Confirm Delete"
        :style="{ width: '26rem' }"
    >
        <p class="m-0">
            Are you sure you want to delete
            <strong>{{ resourceType }}/{{ resourceName }}</strong>
            <template v-if="namespaced && globalStore.namespace">
                in namespace <strong>{{ globalStore.namespace }}</strong>
            </template>?
        </p>
        <p class="text-muted mt-2 mb-0" style="font-size: 0.85rem;">
            This action cannot be undone.
        </p>
        <template #footer>
            <Button
                label="Cancel"
                severity="secondary"
                text
                :disabled="deleting"
                @click="isDialogVisible = false"
            />
            <Button
                label="Delete"
                severity="danger"
                icon="pi pi-trash"
                :loading="deleting"
                @click="confirmDelete"
            />
        </template>
    </Dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useToast } from 'primevue/usetoast';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';
import { useRbacCheck } from '@src/composables/useRbacCheck';

const inputprops = defineProps({
    resourceType: {
        type: String,
        required: true
    },
    resourceName: {
        type: String,
        required: true
    },
    namespaced: {
        type: Boolean,
        default: true
    },
    buttonText: {
        type: String,
        default: 'Delete'
    }
});
const emit = defineEmits(['deleted']);
const toast = useToast();

const isDialogVisible = ref(false);
const deleting = ref(false);

const { allowed: canDelete } = useRbacCheck(
    'delete',
    () => inputprops.resourceType,
    () => inputprops.namespaced
);

const confirmDelete = async () => {
    deleting.value = true;
    try {
        await rpcCall('kube.deleteResource', {
            resourceType: inputprops.resourceType,
            name: inputprops.resourceName,
            namespace: inputprops.namespaced ? (globalStore.namespace ?? undefined) : undefined,
            context: globalStore.context ?? undefined
        });
        isDialogVisible.value = false;
        emit('deleted');
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Delete failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    } finally {
        deleting.value = false;
    }
};
</script>

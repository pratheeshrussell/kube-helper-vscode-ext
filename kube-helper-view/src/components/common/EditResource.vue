<template>
    <div class="d-flex align-items-center mx-2">
        <Button
            icon="pi pi-pencil"
            :label="buttonText"
            size="small"
            aria-label="Edit Resource"
            :disabled="!canEdit"
            v-tooltip.bottom="canEdit ? undefined : 'Insufficient RBAC permissions'"
            @click="sendEditCommand"
        />
    </div>
</template>

<script setup lang="ts">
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
        default: 'Edit'
    }
});
const emit = defineEmits(['command-run']);
const toast = useToast();

const { allowed: canEdit } = useRbacCheck(
    'update',
    () => inputprops.resourceType,
    () => inputprops.namespaced
);

const sendEditCommand = async () => {
    try {
        await rpcCall('ui.openResourceEditor', {
            resourceType: inputprops.resourceType,
            name: inputprops.resourceName,
            namespace: inputprops.namespaced ? (globalStore.namespace ?? undefined) : undefined,
            context: globalStore.context ?? undefined
        });
        emit('command-run');
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to open YAML editor',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000
        });
    }
};
</script>

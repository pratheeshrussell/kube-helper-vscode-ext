<template>
    <Button
        label="Debug"
        icon="pi pi-bug"
        severity="warn"
        size="small"
        class="mx-2"
        aria-label="Debug pod with ephemeral container or copy"
        @click="openDialog"
    />

    <Dialog
        v-model:visible="visible"
        modal
        :header="`Debug Pod: ${podName}`"
        :style="{ width: '36rem', maxWidth: '95vw' }"
    >
        <div class="debug-dialog-body">
            <!-- Mode Selector -->
            <div class="mode-tabs" role="tablist">
                <button
                    type="button"
                    class="mode-tab"
                    :class="{ active: mode === 'ephemeral' }"
                    @click="mode = 'ephemeral'"
                >
                    <i class="pi pi-plus-circle" />
                    <span>Ephemeral</span>
                </button>
                <button
                    type="button"
                    class="mode-tab"
                    :class="{ active: mode === 'copy-image' }"
                    @click="mode = 'copy-image'"
                >
                    <i class="pi pi-copy" />
                    <span>Copy + Sidecar</span>
                </button>
                <button
                    type="button"
                    class="mode-tab"
                    :class="{ active: mode === 'copy-override' }"
                    @click="mode = 'copy-override'"
                >
                    <i class="pi pi-wrench" />
                    <span>Copy + Override</span>
                </button>
            </div>

            <div class="mode-hint">
                <template v-if="mode === 'ephemeral'">
                    Attaches an ephemeral debug container to the running pod without restarting it (ideal for distroless images).
                </template>
                <template v-else-if="mode === 'copy-image'">
                    Clones the pod (<code>--copy-to</code>) with an extra debug sidecar container in a safe sandbox.
                </template>
                <template v-else>
                    Clones a crashing pod (<code>CrashLoopBackOff</code>) and replaces the container command so you can inspect its volumes, env, and files.
                </template>
            </div>

            <div class="form-grid" v-if="!editManually">
                <div class="form-row" v-if="mode !== 'ephemeral'">
                    <label for="dbg-copy-name">Copy Pod Name</label>
                    <InputText id="dbg-copy-name" v-model="copyPodName" size="small" />
                </div>

                <div class="form-row" v-if="mode === 'ephemeral' || mode === 'copy-override'">
                    <label for="dbg-target">Target Container</label>
                    <Select
                        v-if="availableContainers.length > 0"
                        id="dbg-target"
                        v-model="targetContainer"
                        :options="availableContainers"
                        placeholder="Select container"
                        size="small"
                        editable
                    />
                    <InputText
                        v-else
                        id="dbg-target"
                        v-model="targetContainer"
                        placeholder="Optional container name"
                        size="small"
                    />
                </div>

                <div class="form-row" v-if="mode !== 'copy-override'">
                    <label for="dbg-image">Debug Image</label>
                    <Select
                        id="dbg-image"
                        v-model="selectedImage"
                        :options="DEBUG_IMAGES"
                        editable
                        size="small"
                    />
                </div>

                <div class="form-row" v-if="mode === 'copy-override'">
                    <label for="dbg-override-img">Override Image</label>
                    <InputText
                        id="dbg-override-img"
                        v-model="overrideImage"
                        placeholder="(optional — keep original image)"
                        size="small"
                    />
                </div>

                <div class="form-row" v-if="mode !== 'copy-override'">
                    <label for="dbg-profile">Security Profile</label>
                    <Select
                        id="dbg-profile"
                        v-model="profile"
                        :options="PROFILE_OPTIONS"
                        optionLabel="label"
                        optionValue="value"
                        size="small"
                    />
                </div>

                <div class="form-row">
                    <label>Shell / Command</label>
                    <div class="shell-choices">
                        <label class="radio-item">
                            <RadioButton v-model="shellChoice" inputId="dbg-sh" value="sh" />
                            <span>sh</span>
                        </label>
                        <label class="radio-item">
                            <RadioButton v-model="shellChoice" inputId="dbg-bash" value="bash" />
                            <span>bash</span>
                        </label>
                        <label class="radio-item" v-if="mode !== 'copy-override'">
                            <RadioButton v-model="shellChoice" inputId="dbg-default" value="default" />
                            <span>Image default</span>
                        </label>
                        <label class="radio-item">
                            <RadioButton v-model="shellChoice" inputId="dbg-custom" value="custom" />
                            <span>Custom</span>
                        </label>
                    </div>
                </div>

                <div class="form-row" v-if="shellChoice === 'custom'">
                    <label for="dbg-custom-cmd">Custom Command</label>
                    <InputText
                        id="dbg-custom-cmd"
                        v-model="customCommand"
                        placeholder="e.g. sleep infinity"
                        size="small"
                    />
                </div>

                <div class="checkbox-row" v-if="mode !== 'ephemeral'">
                    <label class="check-item">
                        <Checkbox v-model="shareProcesses" binary />
                        <span>Share process namespace</span>
                    </label>
                    <label class="check-item">
                        <Checkbox v-model="sameNode" binary />
                        <span>Schedule on same node (<code>--same-node</code>)</span>
                    </label>
                    <label class="check-item">
                        <Checkbox v-model="autoCleanup" binary />
                        <span>Auto-delete copied pod on exit</span>
                    </label>
                </div>
            </div>

            <!-- Command Preview / Manual Edit -->
            <div class="preview-section">
                <div class="preview-header">
                    <span class="preview-label">Command</span>
                    <div class="preview-controls">
                        <label class="check-item">
                            <Checkbox v-model="editManually" binary />
                            <span>Edit manually</span>
                        </label>
                        <Button
                            icon="pi pi-copy"
                            size="small"
                            text
                            rounded
                            severity="secondary"
                            aria-label="Copy command"
                            v-tooltip.top="'Copy command'"
                            @click="copyPreview"
                        />
                    </div>
                </div>

                <Textarea
                    v-if="editManually"
                    v-model="manualCommand"
                    autoResize
                    rows="3"
                    class="w-100 manual-textarea"
                />
                <pre v-else class="command-preview selectable">{{ generatedCommand }}</pre>
            </div>
        </div>

        <template #footer>
            <Button label="Cancel" severity="secondary" size="small" text @click="visible = false" />
            <Button
                label="Start Debug Session"
                icon="pi pi-play"
                size="small"
                :disabled="!effectiveCommand"
                @click="runDebug"
            />
        </template>
    </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import RadioButton from 'primevue/radiobutton';
import Select from 'primevue/select';
import Textarea from 'primevue/textarea';
import { useToast } from 'primevue/usetoast';
import {
    buildDefaultCopyPodName,
    buildPodDebugCommand,
    type PodDebugMode,
    type PodDebugProfile,
} from '@common/podDebugCommand';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

const DEBUG_IMAGES = [
    'nicolaka/netshoot:latest',
    'busybox:latest',
    'alpine:latest',
    'ubuntu:latest',
    'praqma/network-multitool:latest',
    'curlimages/curl:latest',
];

const PROFILE_OPTIONS: Array<{ label: string; value: PodDebugProfile }> = [
    { label: 'Default (kubectl legacy)', value: '' },
    { label: 'general', value: 'general' },
    { label: 'netadmin (tcpdump / ss / ip)', value: 'netadmin' },
    { label: 'baseline', value: 'baseline' },
    { label: 'restricted', value: 'restricted' },
    { label: 'sysadmin (privileged)', value: 'sysadmin' },
];

const props = defineProps({
    podName: {
        type: String,
        required: true,
    },
    container: {
        type: String,
        default: undefined,
    },
});

const toast = useToast();
const visible = ref(false);
const mode = ref<PodDebugMode>('ephemeral');
const selectedImage = ref('nicolaka/netshoot:latest');
const targetContainer = ref(props.container || '');
const availableContainers = ref<string[]>([]);
const copyPodName = ref('');
const overrideImage = ref('');
const profile = ref<PodDebugProfile>('');
const shellChoice = ref<'sh' | 'bash' | 'default' | 'custom'>('sh');
const customCommand = ref('');
const shareProcesses = ref(true);
const sameNode = ref(false);
const autoCleanup = ref(true);
const editManually = ref(false);
const manualCommand = ref('');

const resolvedCommandArg = computed(() => {
    if (shellChoice.value === 'default') return undefined;
    if (shellChoice.value === 'custom') return customCommand.value.trim() || undefined;
    return shellChoice.value;
});

const generatedCommand = computed(() =>
    buildPodDebugCommand({
        mode: mode.value,
        podName: props.podName,
        namespace: globalStore.namespace ?? undefined,
        context: globalStore.context ?? undefined,
        image: selectedImage.value,
        targetContainer: targetContainer.value || undefined,
        copyPodName: copyPodName.value || undefined,
        overrideImage: overrideImage.value || undefined,
        profile: profile.value,
        shareProcesses: shareProcesses.value,
        sameNode: sameNode.value,
        autoCleanup: autoCleanup.value,
        command: resolvedCommandArg.value,
    })
);

const effectiveCommand = computed(() =>
    (editManually.value ? manualCommand.value : generatedCommand.value).trim()
);

watch(editManually, (manual) => {
    if (manual) {
        manualCommand.value = generatedCommand.value;
    }
});

watch(mode, (nextMode) => {
    if (nextMode === 'copy-override' && shellChoice.value === 'default') {
        shellChoice.value = 'sh';
    }
});

const loadContainers = async () => {
    if (props.container) {
        availableContainers.value = [props.container];
        targetContainer.value = props.container;
        return;
    }
    try {
        const pod = await rpcCall('kube.getResource', {
            resourceType: 'pod',
            name: props.podName,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
            output: 'json',
        });
        const names: string[] = Array.isArray(pod?.spec?.containers)
            ? pod.spec.containers
                  .map((c: any) => c?.name)
                  .filter((n: unknown): n is string => typeof n === 'string' && n.length > 0)
            : [];
        availableContainers.value = names;
        if (!targetContainer.value && names.length > 0) {
            targetContainer.value = names[0];
        }
    } catch {
        availableContainers.value = [];
    }
};

const openDialog = () => {
    copyPodName.value = buildDefaultCopyPodName(props.podName);
    editManually.value = false;
    visible.value = true;
    void loadContainers();
};

const copyPreview = async () => {
    if (!effectiveCommand.value) return;
    try {
        await navigator.clipboard.writeText(effectiveCommand.value);
        toast.add({ severity: 'success', summary: 'Command copied', life: 2200 });
    } catch {
        toast.add({
            severity: 'warn',
            summary: 'Copy unavailable',
            detail: 'Clipboard access was blocked in this webview.',
            life: 3000,
        });
    }
};

const runDebug = async () => {
    if (!effectiveCommand.value) return;
    visible.value = false;
    try {
        await rpcCall('terminal.run', { command: effectiveCommand.value });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to start debug session',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    }
};
</script>

<style scoped>
.debug-dialog-body {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
}

.mode-tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.35rem;
    padding: 3px;
    border-radius: 7px;
    border: 1px solid var(--surface-border);
    background-color: rgba(0, 0, 0, 0.2);
}

.mode-tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    padding: 0.4rem 0.5rem;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--text-color-secondary);
    font-size: 0.82rem;
    font-weight: 500;
    cursor: pointer;
    font-family: inherit;
}

.mode-tab:hover {
    color: var(--text-color);
}

.mode-tab.active {
    background-color: var(--primary-color, #3b82f6);
    color: #ffffff;
}

.mode-hint {
    font-size: 0.82rem;
    color: var(--text-color-secondary);
    line-height: 1.4;
}

.form-grid {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
}

.form-row {
    display: grid;
    grid-template-columns: 9rem 1fr;
    align-items: center;
    gap: 0.65rem;
    font-size: 0.85rem;
}

.form-row > label {
    font-weight: 600;
    color: var(--text-color-secondary);
}

.shell-choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
}

.radio-item,
.check-item {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.83rem;
    cursor: pointer;
}

.checkbox-row {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    padding-top: 0.2rem;
}

.preview-section {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding-top: 0.4rem;
    border-top: 1px solid var(--surface-border);
}

.preview-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
}

.preview-label {
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-color-secondary);
}

.preview-controls {
    display: flex;
    align-items: center;
    gap: 0.4rem;
}

.command-preview {
    margin: 0;
    padding: 0.55rem 0.7rem;
    border-radius: 6px;
    background-color: rgba(0, 0, 0, 0.25);
    border: 1px solid var(--surface-border);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.78rem;
    white-space: pre-wrap;
    word-break: break-all;
}

.manual-textarea {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.8rem;
}
</style>

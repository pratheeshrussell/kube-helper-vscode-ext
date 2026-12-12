<template>
    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
        <IconField>
            <InputIcon>
                <i class="pi pi-search" />
            </InputIcon>
            <InputText v-model="searchTerm" placeholder="Find" />
        </IconField>
        <div class="d-flex align-items-center flex-wrap gap-2">
            <span class="d-flex align-items-center" v-if="allowPrevious">
                <Checkbox v-model="addPrevOption" inputId="log-prev" binary />
                <label for="log-prev" class="mx-1">Previous</label>
            </span>
            <span class="d-flex align-items-center">
                <Checkbox v-model="showTimestamps" inputId="log-ts" binary />
                <label for="log-ts" class="mx-1">Timestamps</label>
            </span>
            <span class="d-flex align-items-center">
                <Checkbox v-model="prettyJson" inputId="log-json" binary />
                <label for="log-json" class="mx-1">Pretty JSON</label>
            </span>
            <span class="d-flex align-items-center">
                <Checkbox v-model="autoScroll" inputId="log-autoscroll" binary />
                <label for="log-autoscroll" class="mx-1">Auto-scroll</label>
            </span>
            <Button
                :label="isStreaming ? 'Stop Stream' : 'Live Stream'"
                :icon="isStreaming ? 'pi pi-stop' : 'pi pi-play'"
                :severity="isStreaming ? 'danger' : 'success'"
                size="small"
                @click="toggleStream"
            />
            <Button
                v-if="isStreaming"
                :label="isPaused ? 'Resume' : 'Pause'"
                :icon="isPaused ? 'pi pi-play-circle' : 'pi pi-pause'"
                severity="secondary"
                size="small"
                @click="togglePause"
            />
            <Button
                icon="pi pi-download"
                severity="secondary"
                size="small"
                outlined
                v-tooltip.bottom="'Download logs'"
                @click="downloadLogs"
            />
            <Button
                label="Terminal"
                icon="pi pi-external-link"
                severity="secondary"
                size="small"
                outlined
                aria-label="Follow log in terminal"
                @click="followLogData"
            />
            <RefreshData :reloadFunction="getLogData" />
        </div>
    </div>
    <div v-if="!loading">
        <v-ace-editor
            :value="displayedLogData"
            readonly
            @init="editorInit"
            lang="text"
            theme="cloud_editor_dark"
            style="height: 360px"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import ace from 'ace-builds';
import { HelperUtils } from '@src/utils/helpers';
import { VAceEditor } from 'vue3-ace-editor';
import { rpcCall, usePushEvent } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

const inputprops = defineProps({
    resourceType: {
        type: String,
        default: 'pod',
    },
    resourceName: {
        type: String,
        required: true,
    },
    labelSelector: {
        type: String,
        default: undefined,
    },
    container: {
        type: String,
        default: undefined,
    },
    allowPrevious: {
        type: Boolean,
        default: false,
    },
    allContainers: {
        type: Boolean,
        default: false,
    },
    tailLines: {
        type: Number,
        default: undefined,
    },
});

const loading = ref(true);
const searchTerm = ref('');

const logData = ref('');
const editor = ref<ace.Editor | null>(null);
const addPrevOption = ref(false);
const showTimestamps = ref(false);
const prettyJson = ref(false);
const autoScroll = ref(true);

const activeStreamId = ref<string | null>(null);
const isStreaming = computed(() => activeStreamId.value !== null);
const isPaused = ref(false);
const pausedBuffer = ref<string[]>([]);

function formatLogLine(line: string): string {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
        return line;
    }
    try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch (_err) {
        return line;
    }
}

const displayedLogData = computed(() => {
    if (!prettyJson.value || !logData.value) {
        return logData.value;
    }
    return logData.value.split('\n').map(formatLogLine).join('\n');
});

const scrollToBottom = async () => {
    if (!autoScroll.value || !editor.value) {
        return;
    }
    await nextTick();
    const session = editor.value.getSession();
    const lineCount = session.getLength();
    editor.value.scrollToLine(lineCount, false, false, () => {});
};

const stopStream = async () => {
    const streamId = activeStreamId.value;
    activeStreamId.value = null;
    isPaused.value = false;
    pausedBuffer.value = [];
    if (streamId) {
        try {
            await rpcCall('logs.stopStream', { streamId });
        } catch (_err) {
            // ignore stop errors on teardown
        }
    }
};

const startStream = async () => {
    await stopStream();
    logData.value = '';
    loading.value = false;
    try {
        const res = await rpcCall('logs.startStream', {
            resourceType: inputprops.resourceType,
            name: inputprops.resourceName,
            labelSelector: inputprops.labelSelector,
            container: inputprops.container,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
            previous: addPrevOption.value,
            allContainers: inputprops.allContainers,
            timestamps: showTimestamps.value,
            tailLines: inputprops.tailLines ?? 200,
        });
        activeStreamId.value = res.streamId;
    } catch (err) {
        logData.value = err instanceof Error ? err.message : String(err);
    }
};

const toggleStream = async () => {
    if (isStreaming.value) {
        await stopStream();
    } else {
        await startStream();
    }
};

const togglePause = () => {
    isPaused.value = !isPaused.value;
    if (!isPaused.value && pausedBuffer.value.length > 0) {
        logData.value += pausedBuffer.value.join('');
        pausedBuffer.value = [];
        void scrollToBottom();
    }
};

usePushEvent('logStreamChunk', ({ streamId, chunk }) => {
    if (streamId !== activeStreamId.value) {
        return;
    }
    if (isPaused.value) {
        pausedBuffer.value.push(chunk);
        return;
    }
    logData.value += chunk;
    void scrollToBottom();
});

usePushEvent('logStreamClosed', ({ streamId, error }) => {
    if (streamId !== activeStreamId.value) {
        return;
    }
    activeStreamId.value = null;
    isPaused.value = false;
    if (error) {
        logData.value += `\n[Stream closed: ${error}]`;
    }
});

const getLogData = async () => {
    loading.value = true;
    try {
        const result = await rpcCall('kube.getLogs', {
            resourceType: inputprops.resourceType,
            name: inputprops.resourceName,
            container: inputprops.container,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
            previous: addPrevOption.value,
            allContainers: inputprops.allContainers,
            tailLines: inputprops.tailLines,
        });
        logData.value = result || '';
        await scrollToBottom();
    } catch (err) {
        logData.value = err instanceof Error ? err.message : String(err);
    } finally {
        loading.value = false;
    }
};

const followLogData = async () => {
    const target =
        inputprops.resourceType && inputprops.resourceType.toLowerCase() !== 'pod'
            ? `${inputprops.resourceType}/${inputprops.resourceName}`
            : inputprops.resourceName;
    const args = ['logs', target];
    if (inputprops.container) {
        args.push('-c', inputprops.container);
    }
    if (addPrevOption.value) {
        args.push('--previous');
    }
    if (inputprops.allContainers) {
        args.push('--all-containers=true');
    }
    if (showTimestamps.value) {
        args.push('--timestamps');
    }
    if (inputprops.tailLines !== undefined) {
        args.push(`--tail=${inputprops.tailLines}`);
    }
    args.push('-f');

    const command = HelperUtils.buildKubectlTerminalCommand(args);
    await rpcCall('terminal.run', { command });
};

const downloadLogs = () => {
    const blob = new Blob([displayedLogData.value || ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${inputprops.resourceName || 'logs'}.log`;
    a.click();
    URL.revokeObjectURL(url);
};

watch([addPrevOption, showTimestamps], () => {
    if (isStreaming.value) {
        void startStream();
    } else {
        void getLogData();
    }
});

watch(
    () => [inputprops.resourceType, inputprops.resourceName, inputprops.container, inputprops.labelSelector],
    () => {
        void stopStream();
        void getLogData();
    }
);

function editorInit(aceEditor: any) {
    aceEditor.commands.removeCommand('find');
    editor.value = aceEditor;
}

watch(searchTerm, () => {
    handleSearch(searchTerm.value);
});

const handleSearch = (searchTerm: string) => {
    if (!editor.value) return;

    const session = editor.value.getSession();

    // Deepseek wrote this
    try {
        session.clearAnnotations();
        session.highlight(new RegExp(''));

        if (searchTerm.trim() === '') {
            editor.value.gotoLine(1, 1, true);
            editor.value.renderer.updateFull();
            return;
        }

        const re_search = new RegExp(HelperUtils.escapeRegex(searchTerm), 'gi');

        const matches: any = [];
        const lines = session.getDocument().getAllLines();

        lines.forEach((line, row) => {
            let match;
            while ((match = re_search.exec(line)) !== null) {
                matches.push({
                    row: row,
                    column: match.index,
                    text: match[0],
                });

                if (match.index === re_search.lastIndex) {
                    re_search.lastIndex++;
                }
            }
        });

        if (matches.length > 0) {
            session.highlight(re_search);
            editor.value.gotoLine(matches[0].row + 1, matches[0].column, true);
            session.setAnnotations(
                matches.map((match: any) => ({
                    row: match.row,
                    column: match.column,
                    text: `Found "${match.text}"`,
                    type: 'info',
                }))
            );
        } else {
            session.setAnnotations([
                {
                    row: 0,
                    column: 0,
                    text: 'No matches found',
                    type: 'warning',
                },
            ]);
        }
    } catch (_e) {
        session.setAnnotations([
            {
                row: 0,
                column: 0,
                text: 'Invalid search pattern',
                type: 'error',
            },
        ]);
    }
    editor.value.renderer.updateFull();
};

onMounted(() => {
    getLogData();
});

onUnmounted(() => {
    void stopStream();
});
</script>

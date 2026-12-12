<template>
    <div class="d-flex justify-content-between mb-2">
            <IconField>
                <InputIcon>
                    <i class="pi pi-search" />
                </InputIcon>
                <InputText v-model="searchTerm" placeholder="Find" />
            </IconField>

            <RefreshData :reloadFunction="getLogs" />
    </div>
    <div v-if="!loading">
        <v-ace-editor v-model:value="logData" readonly @init="editorInit" lang="text" theme="cloud_editor_dark"
            style="height: 300px" />
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import ace from 'ace-builds';
import { HelperUtils } from '@src/utils/helpers';
import { VAceEditor } from 'vue3-ace-editor';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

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
    }
});

const loading = ref(true);
const searchTerm = ref('');

const logData = ref('');
const editor = ref<ace.Editor | null>(null);

const getLogs = async () => {
    loading.value = true;
    try {
        const result = await rpcCall('kube.describeResource', {
            resourceType: inputprops.resourceType,
            name: inputprops.resourceName,
            namespace: inputprops.namespaced ? (globalStore.namespace ?? undefined) : undefined,
            context: globalStore.context ?? undefined
        });
        logData.value = result || '';
    } catch (err) {
        logData.value = err instanceof Error ? err.message : String(err);
    } finally {
        loading.value = false;
    }
};

function editorInit(aceEditor: any) {
    aceEditor.commands.removeCommand('find');
    editor.value = aceEditor;
}

watch(searchTerm, () => {
    handleSearch(searchTerm.value);
});

watch(
    () => [inputprops.resourceType, inputprops.resourceName, inputprops.namespaced],
    () => {
        getLogs();
    }
);

function handleSearch(searchTerm: string) {
    if (!editor.value) return;

    const session = editor.value.getSession();

    // Deepseek wrote this
    try {
        session.clearAnnotations();
        session.highlight(new RegExp(''));

        if(searchTerm.trim() === '') {
            editor.value.gotoLine(1,1, true);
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
                    text: match[0]
                });

                // Avoid infinite loop for zero-length matches
                if (match.index === re_search.lastIndex) {
                    re_search.lastIndex++;
                }
            }
        });

        // Highlight matches
        if (matches.length > 0) {
            session.highlight(re_search);

            // Scroll to first match
            editor.value.gotoLine(matches[0].row + 1, matches[0].column, true);

            // Add annotations for all matches
            session.setAnnotations(matches.map((match: any) => ({
                row: match.row,
                column: match.column,
                text: `Found "${match.text}"`,
                type: 'info' // can be 'error', 'warning', or 'info'
            })));
        } else {
            session.setAnnotations([{
                row: 0,
                column: 0,
                text: 'No matches found',
                type: 'warning'
            }]);
        }
    } catch (e) {
        //console.error('Invalid search pattern:', e);
        session.setAnnotations([{
            row: 0,
            column: 0,
            text: 'Invalid search pattern',
            type: 'error'
        }]);
    }
    // Force editor to update
  editor.value.renderer.updateFull();
}

onMounted(() => {
    getLogs();
});
</script>
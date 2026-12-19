<template>
    <Button
        :label="compact ? undefined : 'Diagnose'"
        icon="pi pi-wrench"
        severity="info"
        size="small"
        :text="compact"
        :rounded="compact"
        :class="compact ? '' : 'mx-2'"
        aria-label="Diagnose resource"
        v-tooltip.top="compact ? 'Diagnose' : undefined"
        :loading="diagnosing"
        @click="runDiagnose"
    />

    <Dialog
        v-model:visible="dialogVisible"
        modal
        :header="`Diagnostics: ${displayKind}/${resourceName}`"
        :style="{ width: '48rem', maxWidth: '95vw' }"
    >
        <div v-if="report" class="diagnose-body">
            <div class="summary-banner" :class="`severity-${report.overallSeverity}`">
                <div class="summary-main">
                    <Tag
                        :value="report.overallSeverity.toUpperCase()"
                        :severity="tagSeverity(report.overallSeverity)"
                    />
                    <span class="summary-headline">{{ report.headline }}</span>
                </div>
                <span v-if="report.redactionCount > 0" class="redaction-badge">
                    <i class="pi pi-shield" />
                    {{ report.redactionCount }} sensitive value{{ report.redactionCount === 1 ? '' : 's' }} redacted
                </span>
            </div>

            <div class="findings-list">
                <div
                    v-for="(finding, idx) in report.findings"
                    :key="`${finding.code}-${idx}`"
                    class="finding-card"
                >
                    <div class="finding-header">
                        <Tag
                            :value="finding.severity.toUpperCase()"
                            :severity="tagSeverity(finding.severity)"
                        />
                        <strong class="finding-title">{{ finding.title }}</strong>
                        <code class="finding-code">{{ finding.code }}</code>
                    </div>
                    <p class="finding-summary">{{ finding.summary }}</p>

                    <div v-if="finding.evidence.length > 0" class="finding-section">
                        <div class="section-label">Evidence</div>
                        <ul class="detail-list">
                            <li v-for="(item, eIdx) in finding.evidence" :key="eIdx">
                                <pre v-if="item.includes('\n')" class="evidence-pre">{{ item }}</pre>
                                <span v-else>{{ item }}</span>
                            </li>
                        </ul>
                    </div>

                    <div v-if="finding.suggestions.length > 0" class="finding-section">
                        <div class="section-label">Suggested Actions</div>
                        <ul class="detail-list">
                            <li v-for="(s, sIdx) in finding.suggestions" :key="sIdx">{{ s }}</li>
                        </ul>
                    </div>

                    <div
                        v-if="finding.suggestedCommands && finding.suggestedCommands.length > 0"
                        class="finding-section"
                    >
                        <div class="section-label">Quick Commands</div>
                        <div
                            v-for="(cmd, cIdx) in finding.suggestedCommands"
                            :key="cIdx"
                            class="command-row"
                        >
                            <code class="command-text">{{ cmd }}</code>
                            <Button
                                icon="pi pi-copy"
                                size="small"
                                text
                                rounded
                                severity="secondary"
                                aria-label="Copy command"
                                v-tooltip.top="'Copy command'"
                                @click="copyCommand(cmd)"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <template #footer>
            <div class="dialog-footer">
                <div class="footer-group">
                    <Button
                        label="Edit YAML"
                        icon="pi pi-file-edit"
                        severity="secondary"
                        size="small"
                        outlined
                        @click="openEditor"
                    />
                    <Button
                        label="Open Full Report"
                        icon="pi pi-file"
                        severity="secondary"
                        size="small"
                        outlined
                        :loading="openingReport"
                        @click="openFullReport"
                    />
                </div>
                <div class="footer-group">
                    <Button
                        label="Hand Off to Chat"
                        icon="pi pi-comments"
                        size="small"
                        :loading="handingOver"
                        @click="handOffToChat"
                    />
                    <Button
                        label="Close"
                        severity="secondary"
                        size="small"
                        text
                        @click="dialogVisible = false"
                    />
                </div>
            </div>
        </template>
    </Dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import { useToast } from 'primevue/usetoast';
import type { DiagnosticReport, DiagnosticSeverity } from '@common/rpcTypes';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';
import { clearAllTooltips } from '@src/utils/tooltipCleanup';

const props = defineProps({
    resourceType: {
        type: String,
        required: true,
    },
    resourceName: {
        type: String,
        required: true,
    },
    displayKind: {
        type: String,
        required: true,
    },
    namespaced: {
        type: Boolean,
        default: true,
    },
    namespaceOverride: {
        type: String,
        default: undefined,
    },
    compact: {
        type: Boolean,
        default: false,
    },
});

const toast = useToast();
const diagnosing = ref(false);
const openingReport = ref(false);
const handingOver = ref(false);
const dialogVisible = ref(false);
const report = ref<DiagnosticReport | null>(null);

const tagSeverity = (severity: DiagnosticSeverity) => {
    switch (severity) {
        case 'critical':
            return 'danger';
        case 'warning':
            return 'warn';
        case 'info':
            return 'info';
        case 'healthy':
            return 'success';
    }
};

const getNamespace = () => {
    if (props.namespaceOverride !== undefined) {
        return props.namespaceOverride;
    }
    return props.namespaced ? (globalStore.namespace ?? undefined) : undefined;
};

const runDiagnose = async () => {
    clearAllTooltips();
    diagnosing.value = true;
    try {
        report.value = await rpcCall('ui.diagnoseResource', {
            resourceType: props.resourceType,
            name: props.resourceName,
            displayKind: props.displayKind,
            namespace: getNamespace(),
            context: globalStore.context ?? undefined,
            openReport: false,
        });
        dialogVisible.value = true;
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Diagnose failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        diagnosing.value = false;
    }
};

const openFullReport = async () => {
    openingReport.value = true;
    try {
        report.value = await rpcCall('ui.diagnoseResource', {
            resourceType: props.resourceType,
            name: props.resourceName,
            displayKind: props.displayKind,
            namespace: getNamespace(),
            context: globalStore.context ?? undefined,
            openReport: true,
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to open report',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        openingReport.value = false;
    }
};

const openEditor = async () => {
    try {
        await rpcCall('ui.openResourceEditor', {
            resourceType: props.resourceType,
            name: props.resourceName,
            namespace: getNamespace(),
            context: globalStore.context ?? undefined,
        });
        dialogVisible.value = false;
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to open editor',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    }
};

const handOffToChat = async () => {
    if (!report.value) {
        return;
    }
    handingOver.value = true;
    try {
        await rpcCall('ui.handoverToChat', {
            prompt: report.value.chatPrompt,
            resourceLabel: `${report.value.kind}/${report.value.name}`,
        });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Chat handover failed',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        handingOver.value = false;
    }
};

const copyCommand = async (cmd: string) => {
    try {
        await navigator.clipboard.writeText(cmd);
        toast.add({
            severity: 'success',
            summary: 'Command copied',
            detail: cmd,
            life: 2500,
        });
    } catch {
        toast.add({
            severity: 'warn',
            summary: 'Copy unavailable',
            detail: 'Clipboard access was blocked in this webview.',
            life: 3000,
        });
    }
};
</script>

<style scoped>
.diagnose-body {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    max-height: 65vh;
    overflow-y: auto;
}

.summary-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    border-radius: 8px;
    border: 1px solid var(--surface-border);
    background-color: var(--surface-card);
}

.summary-banner.severity-critical {
    border-color: var(--red-500, #ef4444);
}

.summary-banner.severity-warning {
    border-color: var(--orange-500, #f59e0b);
}

.summary-banner.severity-healthy {
    border-color: var(--green-500, #22c55e);
}

.summary-main {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
}

.summary-headline {
    font-weight: 600;
}

.redaction-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.8rem;
    color: var(--text-color-secondary);
}

.findings-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
}

.finding-card {
    padding: 0.85rem 1rem;
    border: 1px solid var(--surface-border);
    border-radius: 8px;
    background-color: var(--surface-card);
}

.finding-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
}

.finding-title {
    font-size: 0.95rem;
}

.finding-code {
    margin-left: auto;
    font-size: 0.75rem;
    color: var(--text-color-secondary);
}

.finding-summary {
    margin: 0.5rem 0 0;
    font-size: 0.9rem;
}

.finding-section {
    margin-top: 0.65rem;
}

.section-label {
    font-size: 0.78rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--text-color-secondary);
    margin-bottom: 0.25rem;
}

.detail-list {
    margin: 0;
    padding-left: 1.2rem;
    font-size: 0.88rem;
}

.detail-list li {
    margin-bottom: 0.25rem;
}

.evidence-pre {
    margin: 0.2rem 0 0;
    padding: 0.45rem 0.6rem;
    border-radius: 6px;
    background-color: rgba(0, 0, 0, 0.2);
    font-size: 0.8rem;
    white-space: pre-wrap;
    word-break: break-word;
}

.command-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.25rem 0.5rem;
    margin-top: 0.25rem;
    border-radius: 6px;
    background-color: rgba(0, 0, 0, 0.18);
}

.command-text {
    font-size: 0.82rem;
    word-break: break-all;
}

.dialog-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
    width: 100%;
}

.footer-group {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
}
</style>

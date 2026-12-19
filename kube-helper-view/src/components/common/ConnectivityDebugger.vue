<template>
    <div class="connectivity-debugger">
        <!-- Top Status & Controls Bar -->
        <div class="conn-header">
            <div class="conn-header-left">
                <Tag
                    v-if="report"
                    :value="statusLabel(report.overallStatus)"
                    :severity="statusSeverity(report.overallStatus)"
                />
                <span class="conn-headline">
                    {{ report ? report.headline : `Checking ${targetKind}/${resourceName}...` }}
                </span>
                <Tag
                    v-if="report?.resolvedExternalTarget"
                    severity="info"
                    :value="`Cross-ns -> ${report.resolvedExternalTarget.namespace}/${report.resolvedExternalTarget.serviceName}`"
                />
            </div>

            <div class="conn-controls">
                <div class="control-field">
                    <label for="conn-src-ns">From NS</label>
                    <Select
                        id="conn-src-ns"
                        v-model="sourceNamespace"
                        :options="namespaceOptions"
                        filter
                        placeholder="Namespace"
                        size="small"
                        class="ns-select"
                        @change="runCheck"
                    />
                </div>

                <div class="control-field" v-if="probeTargets.length > 1">
                    <label for="conn-port">Target</label>
                    <Select
                        id="conn-port"
                        v-model="selectedProbeIndex"
                        :options="probeOptions"
                        optionLabel="label"
                        optionValue="value"
                        size="small"
                        class="port-select"
                    />
                </div>

                <Button
                    v-if="activeProbeTarget"
                    label="Live Probe"
                    icon="pi pi-play"
                    size="small"
                    severity="success"
                    outlined
                    v-tooltip.bottom="`Run disposable netshoot DNS + TCP check from ${sourceNamespace} to ${activeProbeTarget.fqdn}:${activeProbeTarget.port}`"
                    @click="runLiveProbe"
                />

                <Button
                    icon="pi pi-refresh"
                    size="small"
                    severity="secondary"
                    text
                    rounded
                    :loading="loading"
                    aria-label="Re-run connectivity check"
                    v-tooltip.bottom="'Re-run checks'"
                    @click="runCheck"
                />
            </div>
        </div>

        <div v-if="loading && !report" class="conn-loading">
            Tracing connectivity path...
        </div>

        <div v-else-if="errorMsg" class="conn-error">
            <i class="pi pi-exclamation-circle" />
            <span>{{ errorMsg }}</span>
        </div>

        <!-- Step-by-Step Hop Pipeline -->
        <div v-else-if="report" class="hop-pipeline">
            <div
                v-for="(hop, idx) in report.hops"
                :key="hop.id"
                class="hop-row"
            >
                <div class="hop-rail">
                    <span class="hop-dot" :class="`dot-${hop.status}`">
                        <i :class="statusIcon(hop.status)" />
                    </span>
                    <span v-if="idx < report.hops.length - 1" class="hop-line" />
                </div>

                <div class="hop-card" :class="`card-${hop.status}`">
                    <div class="hop-card-header">
                        <span class="hop-title">{{ hop.step }}. {{ hop.title }}</span>
                        <Tag
                            :value="statusLabel(hop.status)"
                            :severity="statusSeverity(hop.status)"
                        />
                    </div>
                    <div class="hop-summary">{{ hop.summary }}</div>
                    <ul v-if="hop.details.length > 0" class="hop-details">
                        <li v-for="(d, dIdx) in hop.details" :key="dIdx" class="selectable">
                            {{ d }}
                        </li>
                    </ul>
                    <div v-if="hop.suggestion" class="hop-suggestion">
                        <i class="pi pi-lightbulb" />
                        <span>{{ hop.suggestion }}</span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch, type PropType } from 'vue';
import Button from 'primevue/button';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { useToast } from 'primevue/usetoast';
import type {
    ConnectivityHopStatus,
    ConnectivityProbeTarget,
    ConnectivityReport,
} from '@common/rpcTypes';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

const props = defineProps({
    targetKind: {
        type: String as PropType<'Service' | 'Ingress'>,
        required: true,
    },
    resourceName: {
        type: String,
        required: true,
    },
});

const toast = useToast();
const loading = ref(true);
const errorMsg = ref('');
const report = ref<ConnectivityReport | null>(null);
const sourceNamespace = ref<string>(globalStore.namespace || 'default');
const namespaceOptions = ref<string[]>([globalStore.namespace || 'default']);
const selectedProbeIndex = ref(0);

const probeTargets = computed<ConnectivityProbeTarget[]>(
    () => report.value?.probeTargets || []
);

const probeOptions = computed(() =>
    probeTargets.value.map((t, idx) => ({
        label: t.label,
        value: idx,
    }))
);

const activeProbeTarget = computed<ConnectivityProbeTarget | null>(() => {
    if (probeTargets.value.length === 0) return null;
    const idx = Math.min(selectedProbeIndex.value, probeTargets.value.length - 1);
    return probeTargets.value[idx] ?? null;
});

const statusLabel = (status: ConnectivityHopStatus) => {
    switch (status) {
        case 'pass':
            return 'PASS';
        case 'warn':
            return 'WARN';
        case 'fail':
            return 'FAIL';
        case 'info':
            return 'INFO';
    }
};

const statusSeverity = (status: ConnectivityHopStatus) => {
    switch (status) {
        case 'pass':
            return 'success';
        case 'warn':
            return 'warn';
        case 'fail':
            return 'danger';
        case 'info':
            return 'info';
    }
};

const statusIcon = (status: ConnectivityHopStatus) => {
    switch (status) {
        case 'pass':
            return 'pi pi-check';
        case 'warn':
            return 'pi pi-exclamation-triangle';
        case 'fail':
            return 'pi pi-times';
        case 'info':
            return 'pi pi-info';
    }
};

const quoteShellArg = (arg: string): string => {
    if (/^[a-zA-Z0-9_./:=,@-]+$/.test(arg)) return arg;
    return `'${arg.replace(/'/g, `'\\''`)}'`;
};

const loadNamespaces = async () => {
    try {
        const res = await rpcCall('kube.listResources', {
            resourceType: 'namespaces',
            context: globalStore.context ?? undefined,
        });
        const items: any[] = Array.isArray(res?.items) ? res.items : [];
        const names = items
            .map((ns) => ns?.metadata?.name)
            .filter((n): n is string => typeof n === 'string' && n.length > 0)
            .sort();
        if (names.length > 0) {
            namespaceOptions.value = names;
        }
    } catch {
        // Keep current namespace if cluster-scoped namespace listing is forbidden
    }
};

const runCheck = async () => {
    if (!props.resourceName) return;
    loading.value = true;
    errorMsg.value = '';
    try {
        const res = await rpcCall('connectivity.check', {
            targetKind: props.targetKind,
            name: props.resourceName,
            namespace: globalStore.namespace ?? 'default',
            context: globalStore.context ?? undefined,
            sourceNamespace: sourceNamespace.value || globalStore.namespace || 'default',
        });
        report.value = res;
        selectedProbeIndex.value = 0;
    } catch (err) {
        errorMsg.value = err instanceof Error ? err.message : String(err);
        report.value = null;
    } finally {
        loading.value = false;
    }
};

const runLiveProbe = async () => {
    const target = activeProbeTarget.value;
    if (!target) return;

    const srcNs = sourceNamespace.value || globalStore.namespace || 'default';
    const probePodName = `net-probe-${Math.random().toString(36).slice(2, 7)}`;
    const baseArgs = ['kubectl', 'run', '--rm', '-it', probePodName, '--image=nicolaka/netshoot:latest', '--restart=Never', '-n', srcNs];
    if (globalStore.context) {
        baseArgs.push('--context', globalStore.context);
    }

    const safeFqdn = quoteShellArg(target.fqdn);
    const probeScript = `echo "=== DNS Lookup (${target.fqdn}) ===" && nslookup ${safeFqdn} && echo "=== TCP Check (${target.fqdn}:${target.port}) ===" && nc -zv -w 3 ${safeFqdn} ${target.port}`;
    const command = `${baseArgs.map(quoteShellArg).join(' ')} -- sh -c ${quoteShellArg(probeScript)}`;

    try {
        await rpcCall('terminal.run', { command });
    } catch (err) {
        toast.add({
            severity: 'error',
            summary: 'Failed to launch live probe',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    }
};

watch(
    () => [props.targetKind, props.resourceName],
    () => {
        sourceNamespace.value = globalStore.namespace || 'default';
        void runCheck();
    }
);

onMounted(() => {
    sourceNamespace.value = globalStore.namespace || 'default';
    void loadNamespaces();
    void runCheck();
});
</script>

<style scoped>
.connectivity-debugger {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
}

.conn-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.65rem;
    padding: 0.65rem 0.85rem;
    border-radius: 8px;
    border: 1px solid var(--surface-border);
    background-color: var(--surface-card);
}

.conn-header-left {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
    min-width: 0;
}

.conn-headline {
    font-weight: 600;
    font-size: 0.9rem;
}

.conn-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
}

.control-field {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.8rem;
    color: var(--text-color-secondary);
}

.ns-select {
    min-width: 10.5rem;
}

.port-select {
    min-width: 10rem;
}

.conn-loading,
.conn-error {
    padding: 1.5rem;
    text-align: center;
    color: var(--text-color-secondary);
}

.conn-error {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    color: var(--red-500, #ef4444);
}

.hop-pipeline {
    display: flex;
    flex-direction: column;
}

.hop-row {
    display: flex;
    gap: 0.75rem;
}

.hop-rail {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 1.75rem;
    flex-shrink: 0;
}

.hop-dot {
    width: 1.65rem;
    height: 1.65rem;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.72rem;
    flex-shrink: 0;
    margin-top: 0.55rem;
}

.hop-dot.dot-pass {
    background-color: rgba(34, 197, 94, 0.2);
    color: var(--green-400, #4ade80);
    border: 1px solid rgba(34, 197, 94, 0.5);
}

.hop-dot.dot-warn {
    background-color: rgba(245, 158, 11, 0.2);
    color: var(--orange-400, #fbbf24);
    border: 1px solid rgba(245, 158, 11, 0.5);
}

.hop-dot.dot-fail {
    background-color: rgba(239, 68, 68, 0.22);
    color: var(--red-400, #f87171);
    border: 1px solid rgba(239, 68, 68, 0.55);
}

.hop-dot.dot-info {
    background-color: rgba(59, 130, 246, 0.18);
    color: var(--blue-400, #60a5fa);
    border: 1px solid rgba(59, 130, 246, 0.45);
}

.hop-line {
    width: 2px;
    flex: 1 1 auto;
    min-height: 0.75rem;
    background-color: var(--surface-border);
    margin: 0.2rem 0;
}

.hop-card {
    flex: 1 1 auto;
    min-width: 0;
    padding: 0.7rem 0.9rem;
    margin-bottom: 0.65rem;
    border-radius: 8px;
    border: 1px solid var(--surface-border);
    border-left-width: 3px;
    background-color: var(--surface-card);
}

.hop-card.card-pass {
    border-left-color: var(--green-500, #22c55e);
}

.hop-card.card-warn {
    border-left-color: var(--orange-500, #f59e0b);
}

.hop-card.card-fail {
    border-left-color: var(--red-500, #ef4444);
}

.hop-card.card-info {
    border-left-color: var(--blue-500, #3b82f6);
}

.hop-card-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
}

.hop-title {
    font-weight: 600;
    font-size: 0.9rem;
}

.hop-summary {
    margin-top: 0.3rem;
    font-size: 0.86rem;
}

.hop-details {
    margin: 0.4rem 0 0;
    padding-left: 1.15rem;
    font-size: 0.81rem;
    color: var(--text-color-secondary);
}

.hop-details li {
    margin-bottom: 0.15rem;
    word-break: break-word;
}

.hop-suggestion {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin-top: 0.5rem;
    padding: 0.4rem 0.6rem;
    border-radius: 6px;
    background-color: rgba(245, 158, 11, 0.1);
    font-size: 0.8rem;
    color: var(--text-color);
}

.hop-suggestion i {
    color: var(--orange-400, #fbbf24);
    margin-top: 0.1rem;
}
</style>

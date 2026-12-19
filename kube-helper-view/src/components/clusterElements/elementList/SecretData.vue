<template>
    <div class="secret-data-view">
        <div class="secret-meta-bar" v-if="secretTypeLabel || (inspection && inspection.tlsKeyMatch === false)">
            <div class="meta-left">
                <template v-if="secretTypeLabel">
                    <span class="meta-label">Secret Type:</span>
                    <Tag :value="secretTypeLabel" severity="secondary" />
                </template>
            </div>
            <div v-if="inspection && inspection.tlsKeyMatch === false" class="meta-right">
                <Tag severity="danger" value="tls.key MISMATCH" icon="pi pi-times" />
            </div>
        </div>

        <!-- TLS Certificate Inspector Dialog (scoped to selected table key) -->
        <Dialog v-if="selectedCertGroup" v-model:visible="tlsDialogVisible" modal
            :style="{ width: '50rem', maxWidth: '95vw' }">
            <template #header>
                <div class="inspector-title">
                    <span><i class="pi pi-lock mr-2" />TLS Certificate: <code>{{ selectedCertGroup.key }}</code></span>
                    <Tag v-if="selectedCertGroup.key === 'tls.crt' && inspection?.tlsKeyMatch === true"
                        severity="success" value="tls.key matches tls.crt" icon="pi pi-check" />
                    <Tag v-else-if="selectedCertGroup.key === 'tls.crt' && inspection?.tlsKeyMatch === false"
                        severity="danger" value="tls.key MISMATCH" icon="pi pi-times" />
                </div>
            </template>

            <div class="tls-dialog-body">
                <div v-if="selectedCertGroup.key === 'tls.crt' && inspection?.tlsKeyMatchError" class="inline-warn">
                    {{ inspection.tlsKeyMatchError }}
                </div>

                <div class="cert-group">
                    <div v-if="selectedCertGroup.error" class="inline-error">{{ selectedCertGroup.error }}</div>

                    <div v-for="cert in selectedCertGroup.certs" :key="`${selectedCertGroup.key}-${cert.index}`"
                        class="cert-card">
                        <div class="cert-header">
                            <Tag :value="certStatusLabel(cert)" :severity="certStatusSeverity(cert.status)" />
                            <Tag :value="certRoleLabel(cert, selectedCertGroup.certs.length)" severity="secondary" />
                            <Tag v-if="cert.isCa" value="CA" severity="info" />
                            <Tag v-if="cert.isSelfSigned" value="Self-Signed" severity="warn" />
                            <span class="expiry-text">{{ expiryText(cert) }}</span>
                        </div>

                        <div class="cert-grid">
                            <div class="cert-field">
                                <span class="field-label">Subject</span>
                                <code class="field-value">{{ cert.subject || '-' }}</code>
                            </div>
                            <div class="cert-field">
                                <span class="field-label">Issuer</span>
                                <code class="field-value">{{ cert.issuer || '-' }}</code>
                            </div>
                            <div class="cert-field">
                                <span class="field-label">Valid From</span>
                                <span class="field-value">{{ formatDate(cert.validFrom) }}</span>
                            </div>
                            <div class="cert-field">
                                <span class="field-label">Valid To</span>
                                <span class="field-value">{{ formatDate(cert.validTo) }}</span>
                            </div>
                            <div class="cert-field">
                                <span class="field-label">Serial Number</span>
                                <code class="field-value">{{ cert.serialNumber }}</code>
                            </div>
                            <div class="cert-field">
                                <span class="field-label">Public Key</span>
                                <span class="field-value">
                                    {{ cert.keyType || 'Unknown' }}<template v-if="cert.keySizeBits"> {{
                                        cert.keySizeBits }}-bit</template>
                                </span>
                            </div>
                            <div class="cert-field full-width">
                                <span class="field-label">SHA-256 Fingerprint</span>
                                <div class="fingerprint-row">
                                    <code class="field-value">{{ cert.fingerprint256 }}</code>
                                    <Button icon="pi pi-copy" size="small" text rounded severity="secondary"
                                        aria-label="Copy fingerprint" v-tooltip.top="'Copy fingerprint'"
                                        @click="copyText(cert.fingerprint256, 'Fingerprint copied')" />
                                </div>
                            </div>
                            <div v-if="cert.subjectAltNames.length > 0" class="cert-field full-width">
                                <span class="field-label">Subject Alternative Names (SANs)</span>
                                <div class="chip-list">
                                    <Tag v-for="(san, sIdx) in cert.subjectAltNames" :key="sIdx" :value="san"
                                        severity="secondary" />
                                </div>
                            </div>
                            <div v-if="cert.keyUsage && cert.keyUsage.length > 0" class="cert-field full-width">
                                <span class="field-label">Key Usage</span>
                                <div class="chip-list">
                                    <Tag v-for="(usage, uIdx) in cert.keyUsage" :key="uIdx" :value="usage"
                                        severity="secondary" />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </Dialog>

        <!-- Docker Config Registry Inspector Dialog -->
        <Dialog
            v-if="inspection && (inspection.dockerRegistries.length > 0 || inspection.dockerParseError)"
            v-model:visible="dockerDialogVisible"
            modal
            :style="{ width: '58rem', maxWidth: '95vw' }"
        >
            <template #header>
                <div class="inspector-title">
                    <span><i class="pi pi-server mr-2" />Docker Registry Access</span>
                    <Tag
                        v-if="inspection.dockerRegistries.length > 0"
                        :value="`${inspection.dockerRegistries.length} ${inspection.dockerRegistries.length === 1 ? 'registry' : 'registries'}`"
                        severity="info"
                    />
                </div>
            </template>

            <div class="tls-dialog-body">
                <div v-if="inspection.dockerParseError" class="inline-error">
                    {{ inspection.dockerParseError }}
                </div>
                <DataTable
                    v-if="inspection.dockerRegistries.length > 0"
                    :value="inspection.dockerRegistries"
                    size="small"
                    dataKey="registry"
                >
                    <Column field="registry" header="Registry" style="min-width: 14rem">
                        <template #body="{ data }">
                            <div class="inline-copy-cell">
                                <code class="selectable">{{ data.registry }}</code>
                                <Button icon="pi pi-copy" size="small" text rounded severity="secondary"
                                    aria-label="Copy registry" v-tooltip.top="'Copy registry'"
                                    @click="copyText(data.registry, 'Registry copied')" />
                            </div>
                        </template>
                    </Column>
                    <Column field="username" header="Username" style="min-width: 10rem">
                        <template #body="{ data }">
                            <span class="selectable">{{ data.username || '-' }}</span>
                        </template>
                    </Column>
                    <Column field="email" header="Email" style="min-width: 10rem">
                        <template #body="{ data }">
                            <span class="selectable">{{ data.email || '-' }}</span>
                        </template>
                    </Column>
                    <Column header="Password / Token" style="min-width: 14rem">
                        <template #body="{ data }">
                            <span v-if="!data.hasPassword" class="text-muted">-</span>
                            <div v-else class="inline-copy-cell">
                                <code class="selectable">
                                    {{ isRegistryRevealed(data.registry) ? data.password : '••••••••' }}
                                </code>
                                <Button :icon="isRegistryRevealed(data.registry) ? 'pi pi-eye-slash' : 'pi pi-eye'"
                                    size="small" text rounded severity="secondary"
                                    :aria-label="isRegistryRevealed(data.registry) ? 'Hide credential' : 'Reveal credential'"
                                    v-tooltip.top="isRegistryRevealed(data.registry) ? 'Hide' : 'Reveal'"
                                    @click="toggleRegistryReveal(data.registry)" />
                                <Button icon="pi pi-copy" size="small" text rounded severity="secondary"
                                    aria-label="Copy password" v-tooltip.top="'Copy password/token'"
                                    @click="copyText(data.password, 'Password/token copied')" />
                            </div>
                        </template>
                    </Column>
                    <Column header="Auth" style="min-width: 8rem">
                        <template #body="{ data }">
                            <Tag :value="data.hasAuth ? 'Configured' : 'Missing'"
                                :severity="data.hasAuth ? 'success' : 'warn'" />
                        </template>
                    </Column>
                </DataTable>
            </div>
        </Dialog>

        <!-- Raw Data Table (always preserved) -->
        <Card class="inspector-card">
            <template #title>
                <div class="inspector-title">
                    <span>Raw Data</span>
                    <span v-if="secretTableData.length > 0" class="raw-count">
                        {{ secretTableData.length }} key{{ secretTableData.length === 1 ? '' : 's' }}
                    </span>
                </div>
            </template>
            <template #content>
                <DataTable v-model:expandedRows="expandedRows" :value="secretTableData" v-model:filters="filters"
                    paginator :rows="10" dataKey="key" filterDisplay="row" :loading="loading">
                    <template #header>
                        <div class="raw-toolbar">
                            <IconField>
                                <InputIcon>
                                    <i class="pi pi-search" />
                                </InputIcon>
                                <InputText v-model="filters['global'].value" placeholder="Search keys" />
                            </IconField>

                            <div class="toolbar-actions">
                                <Button v-if="secretTableData.length > 0"
                                    :label="allRevealed ? 'Hide All' : 'Reveal All'"
                                    :icon="allRevealed ? 'pi pi-eye-slash' : 'pi pi-eye'" severity="secondary"
                                    size="small" outlined @click="toggleRevealAll" />
                                <RefreshData :reloadFunction="loadSecret" />
                            </div>
                        </div>
                    </template>
                    <template #empty> No data found. </template>
                    <template #loading> Loading secret. Please wait. </template>

                    <Column expander style="width: 3.5rem" />
                    <Column field="key" header="Key" style="min-width: 12rem">
                        <template #body="{ data }">
                            <code class="selectable">{{ data.key }}</code>
                        </template>
                    </Column>
                    <Column header="Value" style="min-width: 16rem">
                        <template #body="{ data }">
                            <Tag v-if="data.isBinary" :value="`Binary (${data.byteLength} bytes)`"
                                severity="secondary" />
                            <code v-else-if="isKeyRevealed(data.key)" class="selectable preview-text">
                                {{ truncate(data.decodedValue, 80) }}
                            </code>
                            <code v-else class="masked-value">••••••••</code>
                        </template>
                    </Column>
                    <Column header="Actions" style="min-width: 10rem">
                        <template #body="{ data }">
                            <div class="action-buttons">
                                <Button v-if="getCertGroup(data.key)" icon="pi pi-lock" size="small" text rounded
                                    :severity="certButtonSeverity(data.key)" aria-label="Inspect TLS certificate"
                                    v-tooltip.top="certButtonTooltip(data.key)" @click="openCertDialog(data.key)" />
                                <Button v-if="isDockerConfigKey(data.key)" icon="pi pi-server" size="small" text rounded
                                    :severity="dockerButtonSeverity" aria-label="Inspect Docker registries"
                                    v-tooltip.top="dockerButtonTooltip" @click="dockerDialogVisible = true" />
                                <Button v-if="!data.isBinary"
                                    :icon="isKeyRevealed(data.key) ? 'pi pi-eye-slash' : 'pi pi-eye'" size="small" text
                                    rounded severity="secondary"
                                    :aria-label="isKeyRevealed(data.key) ? 'Hide value' : 'Reveal value'"
                                    v-tooltip.top="isKeyRevealed(data.key) ? 'Hide value' : 'Reveal value'"
                                    @click="toggleKeyReveal(data.key)" />
                                <Button v-if="!data.isBinary" icon="pi pi-copy" size="small" text rounded
                                    severity="secondary" aria-label="Copy decoded value"
                                    v-tooltip.top="'Copy decoded value'"
                                    @click="copyText(data.decodedValue, `Copied decoded '${data.key}'`)" />
                                <Button icon="pi pi-code" size="small" text rounded severity="secondary"
                                    aria-label="Copy base64 value" v-tooltip.top="'Copy raw base64'"
                                    @click="copyText(data.value, `Copied base64 '${data.key}'`)" />
                            </div>
                        </template>
                    </Column>
                    <template #expansion="slotProps">
                        <div class="expansion-box">
                            <template v-if="slotProps.data.isBinary">
                                <div class="text-muted">
                                    Binary payload ({{ slotProps.data.byteLength }} bytes). Use "Copy raw base64" to
                                    export.
                                </div>
                            </template>
                            <template v-else-if="!isKeyRevealed(slotProps.data.key)">
                                <div class="masked-expansion">
                                    <span>Value is hidden for safety.</span>
                                    <Button label="Reveal" icon="pi pi-eye" size="small" severity="secondary" outlined
                                        @click="toggleKeyReveal(slotProps.data.key)" />
                                </div>
                            </template>
                            <pre v-else class="decoded-pre selectable">{{ slotProps.data.decodedValue }}</pre>
                        </div>
                    </template>
                </DataTable>
            </template>
        </Card>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { FilterMatchMode } from '@primevue/core/api';
import { useRoute } from 'vue-router';
import { useToast } from 'primevue/usetoast';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import type {
    SecretCertificateGroup,
    SecretInspectionResult,
    TlsCertificateInfo,
} from '@common/rpcTypes';
import type { SecretType } from '@src/types/secret.type';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

interface EnhancedSecretRow {
    key: string;
    value: string;
    decodedValue: string;
    isBinary: boolean;
    byteLength: number;
}

const route = useRoute();
const toast = useToast();

const secretName = ref('');
const secretTypeLabel = ref('');
const secretTableData = ref<EnhancedSecretRow[]>([]);
const inspection = ref<SecretInspectionResult | null>(null);
const loading = ref(true);
const tlsDialogVisible = ref(false);
const dockerDialogVisible = ref(false);
const selectedCertKey = ref<string | null>(null);
const revealedKeys = ref<Set<string>>(new Set());
const revealedRegistries = ref<Set<string>>(new Set());

const isDockerConfigKey = (key: string): boolean => {
    if (key !== '.dockerconfigjson' && key !== '.dockercfg') {
        return false;
    }
    return Boolean(
        inspection.value &&
            (inspection.value.dockerRegistries.length > 0 || inspection.value.dockerParseError)
    );
};

const dockerButtonSeverity = computed(() =>
    inspection.value?.dockerParseError ? 'danger' : 'info'
);

const dockerButtonTooltip = computed(() => {
    if (inspection.value?.dockerParseError) {
        return 'Inspect Docker config (parse error)';
    }
    const count = inspection.value?.dockerRegistries.length || 0;
    return `Inspect Docker registries (${count})`;
});

const certGroupsByKey = computed(() => {
    const map = new Map<string, SecretCertificateGroup>();
    for (const group of inspection.value?.certificates || []) {
        map.set(group.key, group);
    }
    return map;
});

const getCertGroup = (key: string): SecretCertificateGroup | undefined =>
    certGroupsByKey.value.get(key);

const selectedCertGroup = computed<SecretCertificateGroup | null>(() =>
    selectedCertKey.value ? (certGroupsByKey.value.get(selectedCertKey.value) ?? null) : null
);

const openCertDialog = (key: string) => {
    selectedCertKey.value = key;
    tlsDialogVisible.value = true;
};

const certButtonSeverity = (key: string) => {
    const group = certGroupsByKey.value.get(key);
    const leaf = group?.certs[0];
    if (!leaf) return 'info';
    if (group?.error || leaf.status === 'expired') return 'danger';
    if (leaf.status === 'expiring_soon' || leaf.status === 'not_yet_valid') return 'warn';
    return 'success';
};

const certButtonTooltip = (key: string) => {
    const group = certGroupsByKey.value.get(key);
    const leaf = group?.certs[0];
    if (!leaf) return 'Inspect certificate';
    return `Inspect TLS cert (${certStatusLabel(leaf)} · ${expiryText(leaf)})`;
};
const filters = ref({
    global: { value: null, matchMode: FilterMatchMode.CONTAINS },
});
const expandedRows = ref({});

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

const decodeBase64Utf8 = (b64: string): { text: string; isBinary: boolean; byteLength: number } => {
    try {
        const binary = atob(b64 || '');
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        const text = utf8Decoder.decode(bytes);
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            if (code === 0 || (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d)) {
                return { text: '', isBinary: true, byteLength: bytes.length };
            }
        }
        return { text, isBinary: false, byteLength: bytes.length };
    } catch {
        const approxBytes = Math.floor(((b64 || '').replace(/=+$/, '').length * 3) / 4);
        return { text: '', isBinary: true, byteLength: approxBytes };
    }
};

const isKeyRevealed = (key: string) => revealedKeys.value.has(key);

const toggleKeyReveal = (key: string) => {
    const next = new Set(revealedKeys.value);
    if (next.has(key)) {
        next.delete(key);
    } else {
        next.add(key);
    }
    revealedKeys.value = next;
};

const allRevealed = computed(() => {
    const textRows = secretTableData.value.filter((r) => !r.isBinary);
    return textRows.length > 0 && textRows.every((r) => revealedKeys.value.has(r.key));
});

const toggleRevealAll = () => {
    if (allRevealed.value) {
        revealedKeys.value = new Set();
    } else {
        revealedKeys.value = new Set(
            secretTableData.value.filter((r) => !r.isBinary).map((r) => r.key)
        );
    }
};

const isRegistryRevealed = (registry: string) => revealedRegistries.value.has(registry);

const toggleRegistryReveal = (registry: string) => {
    const next = new Set(revealedRegistries.value);
    if (next.has(registry)) {
        next.delete(registry);
    } else {
        next.add(registry);
    }
    revealedRegistries.value = next;
};

const copyText = async (value: string, successMessage: string) => {
    try {
        await navigator.clipboard.writeText(value);
        toast.add({ severity: 'success', summary: successMessage, life: 2200 });
    } catch {
        toast.add({
            severity: 'warn',
            summary: 'Copy unavailable',
            detail: 'Clipboard access was blocked in this webview.',
            life: 3000,
        });
    }
};

const truncate = (str: string, maxLen: number) =>
    str.length > maxLen ? `${str.slice(0, maxLen - 3)}...` : str;

const formatDate = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

const certStatusSeverity = (status: TlsCertificateInfo['status']) => {
    switch (status) {
        case 'valid':
            return 'success';
        case 'expiring_soon':
            return 'warn';
        case 'expired':
            return 'danger';
        case 'not_yet_valid':
            return 'warn';
    }
};

const certStatusLabel = (cert: TlsCertificateInfo) => {
    switch (cert.status) {
        case 'valid':
            return 'VALID';
        case 'expiring_soon':
            return 'EXPIRING SOON';
        case 'expired':
            return 'EXPIRED';
        case 'not_yet_valid':
            return 'NOT YET VALID';
    }
};

const certRoleLabel = (cert: TlsCertificateInfo, total: number) => {
    if (cert.index === 0) return 'Leaf';
    if (cert.isCa && cert.index === total - 1) return 'Root / CA';
    return `Chain #${cert.index + 1}`;
};

const expiryText = (cert: TlsCertificateInfo) => {
    if (cert.status === 'expired') {
        const ago = Math.abs(cert.daysUntilExpiry);
        return `Expired ${ago} day${ago === 1 ? '' : 's'} ago`;
    }
    if (cert.status === 'not_yet_valid') {
        return `Starts ${formatDate(cert.validFrom)}`;
    }
    return `${cert.daysUntilExpiry} day${cert.daysUntilExpiry === 1 ? '' : 's'} remaining`;
};

const loadSecret = async () => {
    loading.value = true;
    revealedKeys.value = new Set();
    revealedRegistries.value = new Set();
    try {
        const scope = {
            name: secretName.value,
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
        };
        const [secretRes, inspectRes] = await Promise.all([
            rpcCall('kube.getResource', { resourceType: 'secret', ...scope }),
            rpcCall('secret.inspect', scope).catch(() => null),
        ]);

        const configDetails = secretRes as SecretType & { type?: string };
        secretTypeLabel.value = configDetails?.type || inspectRes?.secretType || 'Opaque';
        inspection.value = inspectRes;

        if (configDetails?.data && Object.keys(configDetails.data).length > 0) {
            secretTableData.value = Object.entries(configDetails.data).map(([key, value]) => {
                const decoded = decodeBase64Utf8(value);
                return {
                    key,
                    value,
                    decodedValue: decoded.text,
                    isBinary: decoded.isBinary,
                    byteLength: decoded.byteLength,
                };
            });
        } else {
            secretTableData.value = [];
        }
    } catch (err) {
        secretTableData.value = [];
        inspection.value = null;
        toast.add({
            severity: 'error',
            summary: 'Failed to load secret',
            detail: err instanceof Error ? err.message : String(err),
            life: 4000,
        });
    } finally {
        loading.value = false;
    }
};

onMounted(() => {
    if (route.params.secretname !== null && typeof route.params.secretname === 'string') {
        secretName.value = route.params.secretname;
        void loadSecret();
    }
});
</script>

<style scoped>
.secret-data-view {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
}

.secret-meta-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.5rem;
}

.meta-left,
.meta-right {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
}

.tls-dialog-body {
    max-height: 70vh;
    overflow-y: auto;
}

.meta-label {
    font-size: 0.85rem;
    color: var(--text-color-secondary);
}

.inspector-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.5rem;
    font-size: 0.95rem;
}

.raw-count {
    font-size: 0.78rem;
    font-weight: 500;
    color: var(--text-color-secondary);
}

.raw-toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
}

.toolbar-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.cert-group {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    margin-bottom: 0.75rem;
}

.cert-group-key {
    font-size: 0.85rem;
    color: var(--text-color-secondary);
}

.cert-card {
    padding: 0.8rem 0.9rem;
    border-radius: 8px;
    border: 1px solid var(--surface-border);
    background-color: var(--surface-card);
}

.cert-header {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin-bottom: 0.65rem;
}

.expiry-text {
    margin-left: auto;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-color-secondary);
}

.cert-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 0.6rem 1rem;
}

.cert-field {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
}

.cert-field.full-width {
    grid-column: 1 / -1;
}

.field-label {
    font-size: 0.72rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--text-color-secondary);
}

.field-value {
    font-size: 0.84rem;
    word-break: break-all;
}

.fingerprint-row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
}

.chip-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
}

.inline-copy-cell,
.action-buttons {
    display: flex;
    align-items: center;
    gap: 0.15rem;
}

.preview-text {
    word-break: break-all;
}

.masked-value {
    color: var(--text-color-secondary);
    letter-spacing: 0.1em;
}

.expansion-box {
    padding: 0.5rem 0.75rem;
}

.masked-expansion {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    color: var(--text-color-secondary);
}

.decoded-pre {
    margin: 0;
    padding: 0.6rem;
    border-radius: 6px;
    background-color: rgba(0, 0, 0, 0.2);
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 0.83rem;
    max-height: 20rem;
    overflow-y: auto;
}

.inline-warn {
    color: var(--orange-500, #f59e0b);
    font-size: 0.85rem;
    margin-bottom: 0.5rem;
}

.inline-error {
    color: var(--red-500, #ef4444);
    font-size: 0.85rem;
    margin-bottom: 0.5rem;
}

.text-muted {
    color: var(--text-color-secondary);
}

.mr-2 {
    margin-right: 0.4rem;
}
</style>

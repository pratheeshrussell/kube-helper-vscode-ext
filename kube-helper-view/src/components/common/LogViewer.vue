<template>
    <div class="log-viewer">
        <!-- Row 1: View Switcher, Level Tabs, Stream & Compact Utility Icons -->
        <div class="log-header-bar">
            <div class="bar-left">
                <div class="segmented-control" role="tablist" aria-label="Log view mode">
                    <button
                        type="button"
                        class="seg-btn"
                        :class="{ active: viewMode === 'structured' }"
                        @click="viewMode = 'structured'"
                    >
                        <i class="pi pi-list" />
                        <span>Structured</span>
                    </button>
                    <button
                        type="button"
                        class="seg-btn"
                        :class="{ active: viewMode === 'raw' }"
                        @click="viewMode = 'raw'"
                    >
                        <i class="pi pi-code" />
                        <span>Raw</span>
                    </button>
                </div>

                <span class="bar-divider" />

                <div class="level-tabs" role="tablist" aria-label="Filter by log level">
                    <button
                        type="button"
                        class="level-tab"
                        :class="{ active: levelFilter === 'all' }"
                        @click="levelFilter = 'all'"
                    >
                        All <span class="tab-count">{{ parsedEntries.length }}</span>
                    </button>
                    <button
                        type="button"
                        class="level-tab tab-error"
                        :class="{ active: levelFilter === 'error', nonzero: levelCounts.error > 0 }"
                        @click="levelFilter = 'error'"
                    >
                        Error <span class="tab-count">{{ levelCounts.error }}</span>
                    </button>
                    <button
                        type="button"
                        class="level-tab tab-warn"
                        :class="{ active: levelFilter === 'warn', nonzero: levelCounts.warn > 0 }"
                        @click="levelFilter = 'warn'"
                    >
                        Warn <span class="tab-count">{{ levelCounts.warn }}</span>
                    </button>
                    <button
                        type="button"
                        class="level-tab tab-info"
                        :class="{ active: levelFilter === 'info' }"
                        @click="levelFilter = 'info'"
                    >
                        Info <span class="tab-count">{{ levelCounts.info }}</span>
                    </button>
                </div>
            </div>

            <div class="bar-right">
                <Button
                    :label="isStreaming ? 'Stop' : 'Live'"
                    :icon="isStreaming ? 'pi pi-stop' : 'pi pi-play'"
                    :severity="isStreaming ? 'danger' : 'success'"
                    :outlined="!isStreaming"
                    size="small"
                    class="stream-btn"
                    @click="toggleStream"
                />
                <Button
                    v-if="isStreaming"
                    :label="isPaused ? `Resume (${pausedBuffer.length})` : 'Pause'"
                    :icon="isPaused ? 'pi pi-play-circle' : 'pi pi-pause'"
                    severity="secondary"
                    outlined
                    size="small"
                    @click="togglePause"
                />

                <span class="bar-divider" />

                <div class="icon-cluster">
                    <Button
                        icon="pi pi-refresh"
                        severity="secondary"
                        size="small"
                        text
                        rounded
                        :loading="loading"
                        aria-label="Refresh logs"
                        v-tooltip.bottom="'Refresh logs'"
                        @click="refreshAll"
                    />
                    <Button
                        icon="pi pi-trash"
                        severity="secondary"
                        size="small"
                        text
                        rounded
                        aria-label="Clear logs"
                        v-tooltip.bottom="'Clear logs'"
                        @click="clearLogs"
                    />
                    <Button
                        icon="pi pi-download"
                        severity="secondary"
                        size="small"
                        text
                        rounded
                        aria-label="Download logs"
                        v-tooltip.bottom="'Download .log'"
                        @click="downloadLogs"
                    />
                    <Button
                        icon="pi pi-external-link"
                        severity="secondary"
                        size="small"
                        text
                        rounded
                        aria-label="Follow log in terminal"
                        v-tooltip.bottom="'Follow in VS Code terminal'"
                        @click="followLogData"
                    />
                    <Button
                        icon="pi pi-sliders-h"
                        :severity="displayOptionsCount > 0 ? 'primary' : 'secondary'"
                        size="small"
                        text
                        rounded
                        aria-label="Display options"
                        v-tooltip.bottom="'Display options (Timestamps, Pretty JSON, Wrap, Auto-scroll)'"
                        @click="toggleOptionsPopover"
                    />
                </div>
            </div>
        </div>

        <!-- Display Options Popover -->
        <Popover ref="optionsPopoverRef">
            <div class="options-popover">
                <div class="popover-title">Display Options</div>
                <label class="popover-option" for="log-ts">
                    <Checkbox v-model="showTimestamps" inputId="log-ts" binary />
                    <span>Timestamps</span>
                </label>
                <label class="popover-option" for="log-json">
                    <Checkbox v-model="prettyJson" inputId="log-json" binary />
                    <span>Pretty JSON</span>
                </label>
                <label class="popover-option" for="log-wrap">
                    <Checkbox v-model="wrapLines" inputId="log-wrap" binary />
                    <span>Wrap lines</span>
                </label>
                <label class="popover-option" for="log-autoscroll">
                    <Checkbox v-model="autoScroll" inputId="log-autoscroll" binary />
                    <span>Auto-scroll</span>
                </label>
            </div>
        </Popover>

        <!-- Row 2: Search, Field Query & Quick Debug Toggles -->
        <div class="log-filter-bar">
            <div class="search-cluster">
                <IconField class="search-input-wrap">
                    <InputIcon>
                        <i class="pi pi-search" />
                    </InputIcon>
                    <InputText
                        v-model="searchTerm"
                        placeholder="Find in logs..."
                        size="small"
                        :invalid="Boolean(searchMatcher.error)"
                        @keydown.enter.prevent="goToNextMatch"
                    />
                </IconField>
                <button
                    type="button"
                    class="chip-toggle mono-chip"
                    :class="{ active: useRegex, invalid: Boolean(searchMatcher.error) }"
                    aria-label="Toggle regular expression search"
                    v-tooltip.bottom="searchMatcher.error ? `Invalid regex: ${searchMatcher.error}` : 'Use Regular Expression'"
                    @click="useRegex = !useRegex"
                >
                    .*
                </button>
                <span v-if="searchTerm.trim()" class="match-counter" :class="{ 'match-error': Boolean(searchMatcher.error) }">
                    <template v-if="searchMatcher.error">Invalid regex</template>
                    <template v-else-if="totalMatches === 0">0</template>
                    <template v-else>{{ activeMatchIndex + 1 }}/{{ totalMatches }}</template>
                </span>
                <Button
                    v-if="totalMatches > 0"
                    icon="pi pi-chevron-up"
                    size="small"
                    text
                    rounded
                    severity="secondary"
                    aria-label="Previous match"
                    v-tooltip.bottom="'Previous match'"
                    @click="goToPrevMatch"
                />
                <Button
                    v-if="totalMatches > 0"
                    icon="pi pi-chevron-down"
                    size="small"
                    text
                    rounded
                    severity="secondary"
                    aria-label="Next match"
                    v-tooltip.bottom="'Next match'"
                    @click="goToNextMatch"
                />
            </div>

            <div class="filter-cluster">
                <IconField class="field-filter-input">
                    <InputIcon>
                        <i class="pi pi-filter" />
                    </InputIcon>
                    <InputText
                        v-model="fieldFilterQuery"
                        placeholder="Filter logs..."
                        size="small"
                    />
                </IconField>
                <Button
                    icon="pi pi-info-circle"
                    size="small"
                    text
                    rounded
                    severity="secondary"
                    aria-label="Filter syntax help"
                    v-tooltip.bottom="'Filter syntax help'"
                    @click="toggleFilterHelpPopover"
                />
            </div>

            <Popover ref="filterHelpPopoverRef">
                <div class="filter-help-popover">
                    <div class="popover-title">Log Filter Syntax</div>
                    <div class="help-row">
                        <span class="help-label">Text</span>
                        <span><code>3000</code> · <code>"port 3000"</code></span>
                    </div>
                    <div class="help-row">
                        <span class="help-label">Exclude</span>
                        <span><code>-health</code> · <code>-"quote-server"</code></span>
                    </div>
                    <div class="help-row">
                        <span class="help-label">Fields</span>
                        <span><code>level=error</code> · <code>status&gt;=500</code> · <code>msg~timeout</code></span>
                    </div>
                    <div class="help-row">
                        <span class="help-label">Nested</span>
                        <span><code>http.status!=200</code> (JSON &amp; <code>key=value</code>)</span>
                    </div>
                    <div class="help-foot">
                        Operators: <code>=</code> <code>!=</code> <code>&gt;</code> <code>&gt;=</code> <code>&lt;</code> <code>&lt;=</code> <code>~</code> (contains). Space-separated terms are AND-ed.
                    </div>
                </div>
            </Popover>

            <div class="quick-toggles">
                <button
                    v-if="allowPrevious"
                    type="button"
                    class="chip-toggle"
                    :class="{ active: addPrevOption }"
                    v-tooltip.bottom="'Show previous terminated container logs'"
                    @click="addPrevOption = !addPrevOption"
                >
                    <i class="pi pi-history" />
                    <span>Previous</span>
                </button>
                <button
                    v-if="viewMode === 'structured'"
                    type="button"
                    class="chip-toggle"
                    :class="{ active: showEvents }"
                    v-tooltip.bottom="'Interleave Kubernetes events inline by timestamp'"
                    @click="showEvents = !showEvents"
                >
                    <i class="pi pi-bolt" />
                    <span>Events</span>
                </button>
                <button
                    v-if="viewMode === 'structured' && hasAnyStackTraces"
                    type="button"
                    class="chip-toggle"
                    :class="{ active: allTracesExpanded }"
                    @click="toggleAllTraces"
                >
                    <i :class="allTracesExpanded ? 'pi pi-chevron-down' : 'pi pi-chevron-right'" />
                    <span>{{ allTracesExpanded ? 'Collapse Traces' : 'Expand Traces' }}</span>
                </button>
            </div>
        </div>

        <div v-if="loading" class="log-loading">
            Loading logs...
        </div>

        <!-- Structured View -->
        <div
            v-else-if="viewMode === 'structured'"
            ref="structuredContainerRef"
            class="structured-viewport"
            :class="{ 'wrap-enabled': wrapLines }"
        >
            <div v-if="isTruncated" class="truncated-banner">
                Showing latest {{ MAX_STRUCTURED_ROWS.toLocaleString() }} of
                {{ mergedTimelineItems.length.toLocaleString() }} items — narrow with filters or switch to
                <strong>Raw (Ace)</strong> to inspect all lines.
            </div>

            <div v-if="visibleTimelineItems.length === 0" class="log-empty">
                <template v-if="parsedEntries.length === 0">No log lines available.</template>
                <template v-else>No log entries match the active filters.</template>
            </div>

            <template v-for="item in visibleTimelineItems" :key="item.id">
                <!-- Correlated K8s Event Marker -->
                <div
                    v-if="item.kind === 'event'"
                    class="event-marker"
                    :class="item.eventType === 'Warning' ? 'event-warning' : 'event-normal'"
                >
                    <i
                        :class="
                            item.eventType === 'Warning'
                                ? 'pi pi-exclamation-triangle'
                                : 'pi pi-info-circle'
                        "
                    />
                    <span class="event-time" :title="item.timestamp">{{ formatShortTime(item.timestamp) }}</span>
                    <Tag
                        :value="item.reason"
                        :severity="item.eventType === 'Warning' ? 'warn' : 'info'"
                    />
                    <span v-if="item.count && item.count > 1" class="event-count">x{{ item.count }}</span>
                    <span class="event-msg">{{ item.message }}</span>
                </div>

                <!-- Structured Log Row -->
                <div
                    v-else
                    :ref="(el) => setRowRef(item.id, el as HTMLElement | null)"
                    class="log-row"
                    :class="[
                        `level-${item.level}`,
                        { 'active-search-row': activeStructuredRowId === item.id },
                    ]"
                >
                    <div class="log-row-main">
                        <span class="line-num">{{ item.lineNumber }}</span>
                        <span class="level-badge" :class="`badge-${item.level}`">
                            {{ shortLevel(item.level) }}
                        </span>
                        <span
                            v-if="showTimestamps && item.timestamp"
                            class="log-ts"
                            :title="item.timestamp"
                        >
                            {{ formatShortTime(item.timestamp) }}
                        </span>
                        <span v-if="item.podPrefix" class="pod-prefix">{{ item.podPrefix }}</span>

                        <span class="log-message selectable">
                            <template v-for="(seg, sIdx) in highlightSegments(item.message)" :key="sIdx">
                                <mark v-if="seg.match" class="search-mark">{{ seg.text }}</mark>
                                <template v-else>{{ seg.text }}</template>
                            </template>
                        </span>

                        <span class="row-pills">
                            <button
                                v-if="item.json"
                                type="button"
                                class="inline-pill"
                                :class="{ active: prettyJson || isJsonExpanded(item.id) }"
                                @click="toggleJsonExpand(item.id)"
                            >
                                { }
                            </button>
                            <button
                                v-if="item.stackLines.length > 0"
                                type="button"
                                class="inline-pill trace-pill"
                                @click="toggleTraceExpand(item.id)"
                            >
                                <i
                                    :class="
                                        isTraceExpanded(item.id)
                                            ? 'pi pi-chevron-down'
                                            : 'pi pi-chevron-right'
                                    "
                                />
                                {{ item.stackLines.length }} stack frame{{ item.stackLines.length === 1 ? '' : 's' }}
                            </button>
                        </span>
                    </div>

                    <pre
                        v-if="item.json && (prettyJson || isJsonExpanded(item.id))"
                        class="json-block selectable"
                    >{{ formatJsonObject(item.json) }}</pre>

                    <pre
                        v-if="item.stackLines.length > 0 && isTraceExpanded(item.id)"
                        class="stack-block selectable"
                    >{{ item.stackLines.join('\n') }}</pre>
                </div>
            </template>
        </div>

        <!-- Raw Ace Editor View -->
        <div v-else class="ace-wrapper">
            <v-ace-editor
                :value="rawAceContent"
                readonly
                @init="editorInit"
                lang="text"
                theme="cloud_editor_dark"
                style="height: 460px"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import ace from 'ace-builds';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import IconField from 'primevue/iconfield';
import InputIcon from 'primevue/inputicon';
import InputText from 'primevue/inputtext';
import Popover from 'primevue/popover';
import Tag from 'primevue/tag';
import { VAceEditor } from 'vue3-ace-editor';
import {
    buildSearchMatcher,
    detectTextLevel,
    matchesFieldPredicates,
    mergeLogsAndEvents,
    parseFieldFilter,
    parseLogText,
    type CorrelatedEventEntry,
    type LogLevel,
    type LogTimelineItem,
    type ParsedLogEntry,
} from '@common/logParser';
import { HelperUtils } from '@src/utils/helpers';
import { rpcCall, usePushEvent } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

const MAX_STRUCTURED_ROWS = 2000;

const KIND_FOR_EVENTS: Record<string, string> = {
    pod: 'Pod',
    pods: 'Pod',
    deployment: 'Deployment',
    deployments: 'Deployment',
    statefulset: 'StatefulSet',
    statefulsets: 'StatefulSet',
    daemonset: 'DaemonSet',
    daemonsets: 'DaemonSet',
    job: 'Job',
    jobs: 'Job',
    replicaset: 'ReplicaSet',
    replicasets: 'ReplicaSet',
};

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
const viewMode = ref<'structured' | 'raw'>('structured');
const levelFilter = ref<'all' | 'error' | 'warn' | 'info'>('all');
const searchTerm = ref('');
const useRegex = ref(false);
const fieldFilterQuery = ref('');

const logData = ref('');
const editor = ref<ace.Editor | null>(null);
const structuredContainerRef = ref<HTMLElement | null>(null);
const optionsPopoverRef = ref<{ toggle: (event: Event) => void } | null>(null);
const filterHelpPopoverRef = ref<{ toggle: (event: Event) => void } | null>(null);
const rowElementMap = new Map<string, HTMLElement>();

const toggleOptionsPopover = (event: Event) => {
    optionsPopoverRef.value?.toggle(event);
};

const toggleFilterHelpPopover = (event: Event) => {
    filterHelpPopoverRef.value?.toggle(event);
};

const addPrevOption = ref(false);
const showTimestamps = ref(false);
const showEvents = ref(false);
const prettyJson = ref(false);
const wrapLines = ref(true);
const autoScroll = ref(true);

const displayOptionsCount = computed(() => {
    let count = 0;
    if (showTimestamps.value) count++;
    if (prettyJson.value) count++;
    return count;
});

const correlatedEvents = ref<CorrelatedEventEntry[]>([]);
const expandedTraces = ref<Set<string>>(new Set());
const expandedJsonRows = ref<Set<string>>(new Set());

const activeStreamId = ref<string | null>(null);
const isStreaming = computed(() => activeStreamId.value !== null);
const isPaused = ref(false);
const pausedBuffer = ref<string[]>([]);

const activeMatchIndex = ref(0);
const aceMatches = ref<Array<{ row: number; column: number; text: string }>>([]);

const setRowRef = (id: string, el: HTMLElement | null) => {
    if (el) {
        rowElementMap.set(id, el);
    } else {
        rowElementMap.delete(id);
    }
};

// Parsed structured entries
const parsedEntries = computed<ParsedLogEntry[]>(() => parseLogText(logData.value));

const levelCounts = computed(() => {
    let error = 0;
    let warn = 0;
    let info = 0;
    for (const entry of parsedEntries.value) {
        if (entry.level === 'error') error++;
        else if (entry.level === 'warn') warn++;
        else if (entry.level === 'info') info++;
    }
    return { error, warn, info };
});

const fieldPredicates = computed(() => parseFieldFilter(fieldFilterQuery.value));
const searchMatcher = computed(() => buildSearchMatcher(searchTerm.value, useRegex.value));

const filteredEntries = computed<ParsedLogEntry[]>(() => {
    return parsedEntries.value.filter((entry) => {
        if (levelFilter.value !== 'all' && entry.level !== levelFilter.value) {
            return false;
        }
        if (
            fieldPredicates.value.length > 0 &&
            !matchesFieldPredicates(entry, fieldPredicates.value)
        ) {
            return false;
        }
        return true;
    });
});

const mergedTimelineItems = computed<LogTimelineItem[]>(() => {
    if (!showEvents.value || correlatedEvents.value.length === 0) {
        return filteredEntries.value;
    }
    return mergeLogsAndEvents(filteredEntries.value, correlatedEvents.value);
});

const isTruncated = computed(() => mergedTimelineItems.value.length > MAX_STRUCTURED_ROWS);

const visibleTimelineItems = computed<LogTimelineItem[]>(() => {
    if (!isTruncated.value) {
        return mergedTimelineItems.value;
    }
    return mergedTimelineItems.value.slice(-MAX_STRUCTURED_ROWS);
});

const hasAnyStackTraces = computed(() =>
    visibleTimelineItems.value.some((item) => item.kind === 'log' && item.stackLines.length > 0)
);

const allTracesExpanded = computed(() => {
    const withTraces = visibleTimelineItems.value.filter(
        (item): item is ParsedLogEntry => item.kind === 'log' && item.stackLines.length > 0
    );
    return withTraces.length > 0 && withTraces.every((item) => expandedTraces.value.has(item.id));
});

const toggleAllTraces = () => {
    if (allTracesExpanded.value) {
        expandedTraces.value = new Set();
    } else {
        expandedTraces.value = new Set(
            visibleTimelineItems.value
                .filter((item): item is ParsedLogEntry => item.kind === 'log' && item.stackLines.length > 0)
                .map((item) => item.id)
        );
    }
};

const isTraceExpanded = (id: string) => expandedTraces.value.has(id);
const toggleTraceExpand = (id: string) => {
    const next = new Set(expandedTraces.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expandedTraces.value = next;
};

const isJsonExpanded = (id: string) => expandedJsonRows.value.has(id);
const toggleJsonExpand = (id: string) => {
    const next = new Set(expandedJsonRows.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expandedJsonRows.value = next;
};

// Structured search matching
const structuredMatchingIds = computed<string[]>(() => {
    const regex = searchMatcher.value.regex;
    if (!regex) {
        return [];
    }
    const ids: string[] = [];
    for (const item of visibleTimelineItems.value) {
        if (item.kind !== 'log') continue;
        regex.lastIndex = 0;
        const haystack =
            item.stackLines.length > 0
                ? `${item.message}\n${item.stackLines.join('\n')}`
                : item.message;
        if (regex.test(haystack)) {
            ids.push(item.id);
        }
    }
    return ids;
});

const totalMatches = computed(() =>
    viewMode.value === 'structured' ? structuredMatchingIds.value.length : aceMatches.value.length
);

const activeStructuredRowId = computed<string | null>(() => {
    if (viewMode.value !== 'structured' || structuredMatchingIds.value.length === 0) {
        return null;
    }
    const idx = Math.min(activeMatchIndex.value, structuredMatchingIds.value.length - 1);
    return structuredMatchingIds.value[idx] ?? null;
});

const highlightSegments = (text: string): Array<{ text: string; match: boolean }> => {
    const regex = searchMatcher.value.regex;
    if (!regex || !text) {
        return [{ text, match: false }];
    }
    const segments: Array<{ text: string; match: boolean }> = [];
    const cloned = new RegExp(regex.source, regex.flags);
    let lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = cloned.exec(text)) !== null) {
        if (m.index > lastIndex) {
            segments.push({ text: text.slice(lastIndex, m.index), match: false });
        }
        if (m[0].length > 0) {
            segments.push({ text: m[0], match: true });
            lastIndex = m.index + m[0].length;
        } else {
            cloned.lastIndex++;
        }
    }
    if (lastIndex < text.length) {
        segments.push({ text: text.slice(lastIndex), match: false });
    }
    return segments.length > 0 ? segments : [{ text, match: false }];
};

// Raw Ace formatted text (respects level filter & prettyJson)
function formatLogLineForRaw(line: string): string {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
        return line;
    }
    try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
        return line;
    }
}

const rawAceContent = computed(() => {
    if (!logData.value) {
        return '';
    }
    let lines: string[];
    if (levelFilter.value === 'all' && fieldPredicates.value.length === 0) {
        lines = logData.value.split(/\r?\n/);
    } else {
        lines = filteredEntries.value.flatMap((entry) => [
            entry.raw,
            ...entry.stackLines,
        ]);
    }
    if (prettyJson.value) {
        return lines.map(formatLogLineForRaw).join('\n');
    }
    return lines.join('\n');
});

const scrollToBottom = async () => {
    if (!autoScroll.value) {
        return;
    }
    await nextTick();
    if (viewMode.value === 'structured') {
        if (structuredContainerRef.value) {
            structuredContainerRef.value.scrollTop = structuredContainerRef.value.scrollHeight;
        }
    } else if (editor.value) {
        const session = editor.value.getSession();
        editor.value.scrollToLine(session.getLength(), false, false, () => {});
    }
};

const scrollToActiveMatch = async () => {
    await nextTick();
    if (viewMode.value === 'structured') {
        const id = activeStructuredRowId.value;
        if (id) {
            const el = rowElementMap.get(id);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    } else if (editor.value && aceMatches.value.length > 0) {
        const match = aceMatches.value[activeMatchIndex.value];
        if (match) {
            editor.value.gotoLine(match.row + 1, match.column, true);
        }
    }
};

const goToNextMatch = () => {
    if (totalMatches.value === 0) return;
    activeMatchIndex.value = (activeMatchIndex.value + 1) % totalMatches.value;
    void scrollToActiveMatch();
};

const goToPrevMatch = () => {
    if (totalMatches.value === 0) return;
    activeMatchIndex.value = (activeMatchIndex.value - 1 + totalMatches.value) % totalMatches.value;
    void scrollToActiveMatch();
};

const syncAceDecorations = () => {
    if (!editor.value || viewMode.value !== 'raw') {
        return;
    }
    const session = editor.value.getSession();
    session.setUseWrapMode(wrapLines.value);
    session.clearAnnotations();
    session.highlight(new RegExp(''));

    const lines = session.getDocument().getAllLines();
    const annotations: Array<{ row: number; column: number; text: string; type: 'error' | 'warning' | 'info' }> = [];

    // Gutter error / warning markers
    for (let row = 0; row < lines.length; row++) {
        const lvl = detectTextLevel(lines[row]);
        if (lvl === 'error') {
            annotations.push({ row, column: 0, text: 'Error log line', type: 'error' });
        } else if (lvl === 'warn') {
            annotations.push({ row, column: 0, text: 'Warning log line', type: 'warning' });
        }
    }

    const { regex, error } = searchMatcher.value;
    const found: Array<{ row: number; column: number; text: string }> = [];

    if (error) {
        aceMatches.value = [];
        annotations.unshift({ row: 0, column: 0, text: `Invalid regex: ${error}`, type: 'error' });
    } else if (regex) {
        for (let row = 0; row < lines.length; row++) {
            const lineRe = new RegExp(regex.source, regex.flags);
            let m: RegExpExecArray | null;
            while ((m = lineRe.exec(lines[row])) !== null) {
                found.push({ row, column: m.index, text: m[0] });
                if (m[0].length === 0) {
                    lineRe.lastIndex++;
                }
            }
        }
        aceMatches.value = found;
        if (found.length > 0) {
            session.highlight(regex);
            if (activeMatchIndex.value >= found.length) {
                activeMatchIndex.value = 0;
            }
            const current = found[activeMatchIndex.value];
            editor.value.gotoLine(current.row + 1, current.column, true);
        }
    } else {
        aceMatches.value = [];
    }

    session.setAnnotations(annotations);
    editor.value.renderer.updateFull();
};

const fetchCorrelatedEvents = async () => {
    if (!showEvents.value || !inputprops.resourceName) {
        correlatedEvents.value = [];
        return;
    }
    const kind = KIND_FOR_EVENTS[inputprops.resourceType.toLowerCase()] || inputprops.resourceType;
    try {
        const res = await rpcCall('kube.listResources', {
            resourceType: 'events',
            namespace: globalStore.namespace ?? undefined,
            context: globalStore.context ?? undefined,
            fieldSelector: `involvedObject.kind=${kind},involvedObject.name=${inputprops.resourceName}`,
        });
        const items: any[] = Array.isArray(res?.items) ? res.items : [];
        correlatedEvents.value = items
            .map((ev, idx): CorrelatedEventEntry | null => {
                const ts =
                    ev?.lastTimestamp ||
                    ev?.eventTime ||
                    ev?.firstTimestamp ||
                    ev?.metadata?.creationTimestamp;
                const ms = ts ? Date.parse(ts) : NaN;
                if (Number.isNaN(ms)) {
                    return null;
                }
                return {
                    id: `ev-${ev?.metadata?.uid || idx}-${ms}`,
                    kind: 'event',
                    timestamp: new Date(ms).toISOString(),
                    timestampMs: ms,
                    eventType: ev?.type === 'Warning' ? 'Warning' : 'Normal',
                    reason: String(ev?.reason || 'Event'),
                    message: String(ev?.message || ''),
                    count: typeof ev?.count === 'number' ? ev.count : undefined,
                };
            })
            .filter((ev): ev is CorrelatedEventEntry => ev !== null);
    } catch {
        correlatedEvents.value = [];
    }
};

const stopStream = async () => {
    const streamId = activeStreamId.value;
    activeStreamId.value = null;
    isPaused.value = false;
    pausedBuffer.value = [];
    if (streamId) {
        try {
            await rpcCall('logs.stopStream', { streamId });
        } catch {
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

const clearLogs = () => {
    logData.value = '';
    pausedBuffer.value = [];
    activeMatchIndex.value = 0;
    aceMatches.value = [];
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
            timestamps: showTimestamps.value,
            tailLines: inputprops.tailLines,
        });
        logData.value = result || '';
        await scrollToBottom();
    } catch (err) {
        logData.value = err instanceof Error ? err.message : String(err);
    } finally {
        loading.value = false;
        await nextTick();
        syncAceDecorations();
    }
};

const refreshAll = async () => {
    if (showEvents.value) {
        void fetchCorrelatedEvents();
    }
    if (isStreaming.value) {
        await startStream();
    } else {
        await getLogData();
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
    const content =
        viewMode.value === 'raw'
            ? rawAceContent.value
            : filteredEntries.value
                  .flatMap((entry) => [entry.raw, ...entry.stackLines])
                  .join('\n');
    const blob = new Blob([content || ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${inputprops.resourceName || 'logs'}.log`;
    a.click();
    URL.revokeObjectURL(url);
};

function editorInit(aceEditor: any) {
    aceEditor.commands.removeCommand('find');
    editor.value = aceEditor;
    aceEditor.getSession().setUseWrapMode(wrapLines.value);
    syncAceDecorations();
}

const shortLevel = (level: LogLevel): string => {
    switch (level) {
        case 'error':
            return 'ERR';
        case 'warn':
            return 'WRN';
        case 'info':
            return 'INF';
        case 'debug':
            return 'DBG';
        default:
            return 'LOG';
    }
};

const formatShortTime = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toISOString().slice(11, 23);
};

const formatJsonObject = (obj: Record<string, unknown>): string => {
    try {
        return JSON.stringify(obj, null, 2);
    } catch {
        return String(obj);
    }
};

watch(showEvents, (enabled) => {
    if (enabled) {
        if (!showTimestamps.value) {
            showTimestamps.value = true;
        }
        void fetchCorrelatedEvents();
    } else {
        correlatedEvents.value = [];
    }
});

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
        if (showEvents.value) {
            void fetchCorrelatedEvents();
        }
    }
);

watch([searchTerm, useRegex, viewMode, levelFilter, wrapLines, rawAceContent], async () => {
    activeMatchIndex.value = 0;
    await nextTick();
    if (viewMode.value === 'raw') {
        syncAceDecorations();
    } else if (searchTerm.value.trim() && structuredMatchingIds.value.length > 0) {
        void scrollToActiveMatch();
    }
});

onMounted(() => {
    void getLogData();
});

onUnmounted(() => {
    void stopStream();
});
</script>

<style scoped>
.log-viewer {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
}

.log-viewer :deep(button),
.log-viewer :deep(input),
.log-viewer label {
    font-family: inherit;
}

.log-header-bar,
.log-filter-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
}

.log-header-bar {
    padding: 0.35rem 0.5rem;
    border-radius: 6px;
    border: 1px solid var(--surface-border);
    background-color: var(--surface-card);
}

.log-filter-bar {
    padding-bottom: 0.25rem;
}

.bar-left,
.bar-right,
.icon-cluster,
.search-cluster,
.quick-toggles {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.35rem;
}

.icon-cluster {
    gap: 0.1rem;
}

.bar-divider {
    width: 1px;
    height: 1.25rem;
    background-color: var(--surface-border);
    margin: 0 0.15rem;
}

.segmented-control {
    display: inline-flex;
    padding: 2px;
    border-radius: 6px;
    border: 1px solid var(--surface-border);
    background-color: rgba(0, 0, 0, 0.2);
}

.seg-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.25rem 0.6rem;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--text-color-secondary);
    font-size: 0.78rem;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
}

.seg-btn:hover {
    color: var(--text-color);
}

.seg-btn.active {
    background-color: var(--primary-color, #3b82f6);
    color: #ffffff;
}

.level-tabs {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
}

.level-tab {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.25rem 0.55rem;
    border-radius: 5px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-color-secondary);
    font-size: 0.78rem;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}

.level-tab:hover {
    background-color: rgba(255, 255, 255, 0.05);
    color: var(--text-color);
}

.level-tab.active {
    background-color: rgba(255, 255, 255, 0.1);
    border-color: var(--surface-border);
    color: var(--text-color);
    font-weight: 600;
}

.level-tab.tab-error.nonzero,
.level-tab.tab-error.active {
    color: var(--red-400, #f87171);
}

.level-tab.tab-error.active {
    background-color: rgba(239, 68, 68, 0.16);
    border-color: rgba(239, 68, 68, 0.45);
}

.level-tab.tab-warn.nonzero,
.level-tab.tab-warn.active {
    color: var(--orange-400, #fbbf24);
}

.level-tab.tab-warn.active {
    background-color: rgba(245, 158, 11, 0.16);
    border-color: rgba(245, 158, 11, 0.45);
}

.level-tab.tab-info.active {
    background-color: rgba(59, 130, 246, 0.16);
    border-color: rgba(59, 130, 246, 0.45);
    color: var(--blue-400, #60a5fa);
}

.tab-count {
    font-size: 0.7rem;
    opacity: 0.75;
}

.stream-btn {
    padding: 0.28rem 0.65rem;
    font-size: 0.78rem;
}

.search-input-wrap {
    width: 14rem;
}

.search-input-wrap :deep(input) {
    width: 100%;
}

.filter-cluster {
    display: flex;
    align-items: center;
    gap: 0.15rem;
    flex: 1 1 16rem;
    min-width: 14rem;
}

.field-filter-input {
    flex: 1 1 auto;
    min-width: 12rem;
}

.field-filter-input :deep(input) {
    width: 100%;
}

.filter-help-popover {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    max-width: 24rem;
    padding: 0.2rem;
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
    font-size: 0.8rem;
}

.help-row {
    display: grid;
    grid-template-columns: 4.5rem 1fr;
    gap: 0.5rem;
    align-items: baseline;
}

.help-label {
    font-weight: 600;
    color: var(--text-color-secondary);
}

.help-row code,
.help-foot code {
    padding: 0.05rem 0.28rem;
    border-radius: 3px;
    background-color: rgba(255, 255, 255, 0.08);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.75rem;
}

.help-foot {
    margin-top: 0.2rem;
    padding-top: 0.4rem;
    border-top: 1px solid var(--surface-border);
    color: var(--text-color-secondary);
    font-size: 0.75rem;
    line-height: 1.45;
}

.chip-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.6rem;
    border-radius: 5px;
    border: 1px solid var(--surface-border);
    background: transparent;
    color: var(--text-color-secondary);
    font-size: 0.78rem;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}

.chip-toggle:hover {
    color: var(--text-color);
    border-color: var(--text-color-secondary);
}

.chip-toggle.active {
    background-color: rgba(59, 130, 246, 0.16);
    border-color: var(--primary-color, #3b82f6);
    color: var(--text-color);
}

.chip-toggle.invalid {
    border-color: var(--red-500, #ef4444);
    color: var(--red-400, #f87171);
}

.mono-chip {
    font-family: var(--vscode-editor-font-family, monospace);
    padding: 0.3rem 0.48rem;
}

.options-popover {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    min-width: 11.5rem;
    padding: 0.2rem;
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
}

.popover-title {
    font-size: 0.74rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-color-secondary);
    padding-bottom: 0.25rem;
    border-bottom: 1px solid var(--surface-border);
}

.popover-option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.84rem;
    cursor: pointer;
}

.match-counter {
    font-size: 0.76rem;
    color: var(--text-color-secondary);
    padding: 0 0.2rem;
}

.match-counter.match-error {
    color: var(--red-500, #ef4444);
}

.log-loading,
.log-empty {
    padding: 2rem;
    text-align: center;
    color: var(--text-color-secondary);
}

.structured-viewport {
    height: 460px;
    min-height: 280px;
    resize: vertical;
    overflow: auto;
    border: 1px solid var(--surface-border);
    border-radius: 6px;
    background-color: var(--surface-card, #18181b);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.82rem;
    line-height: 1.45;
}

.truncated-banner {
    position: sticky;
    top: 0;
    z-index: 2;
    padding: 0.35rem 0.75rem;
    font-family: inherit;
    font-size: 0.78rem;
    background-color: rgba(245, 158, 11, 0.16);
    border-bottom: 1px solid var(--orange-500, #f59e0b);
    color: var(--text-color);
}

.log-row {
    padding: 0.2rem 0.6rem;
    border-bottom: 1px solid rgba(255, 255, 255, 0.04);
    border-left: 3px solid transparent;
}

.log-row.level-error {
    border-left-color: var(--red-500, #ef4444);
    background-color: rgba(239, 68, 68, 0.08);
}

.log-row.level-warn {
    border-left-color: var(--orange-500, #f59e0b);
    background-color: rgba(245, 158, 11, 0.07);
}

.log-row.level-debug {
    opacity: 0.78;
}

.log-row.active-search-row {
    outline: 1px solid var(--primary-color, #3b82f6);
    background-color: rgba(59, 130, 246, 0.14);
}

.log-row-main {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
    white-space: pre;
}

.wrap-enabled .log-row-main {
    white-space: pre-wrap;
    word-break: break-word;
}

.line-num {
    min-width: 2.5rem;
    text-align: right;
    color: var(--text-color-secondary);
    opacity: 0.6;
    user-select: none;
    flex-shrink: 0;
}

.level-badge {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.05rem 0.32rem;
    border-radius: 4px;
    flex-shrink: 0;
    user-select: none;
}

.badge-error {
    background-color: rgba(239, 68, 68, 0.22);
    color: var(--red-400, #f87171);
}

.badge-warn {
    background-color: rgba(245, 158, 11, 0.22);
    color: var(--orange-400, #fbbf24);
}

.badge-info {
    background-color: rgba(59, 130, 246, 0.18);
    color: var(--blue-400, #60a5fa);
}

.badge-debug {
    background-color: rgba(148, 163, 184, 0.16);
    color: var(--text-color-secondary);
}

.badge-unknown {
    background-color: rgba(148, 163, 184, 0.12);
    color: var(--text-color-secondary);
}

.log-ts {
    color: var(--text-color-secondary);
    font-size: 0.76rem;
    flex-shrink: 0;
}

.pod-prefix {
    color: var(--primary-color, #60a5fa);
    font-size: 0.76rem;
    flex-shrink: 0;
}

.log-message {
    flex: 1 1 auto;
    min-width: 0;
}

.search-mark {
    background-color: rgba(250, 204, 21, 0.35);
    color: inherit;
    border-radius: 2px;
    padding: 0 1px;
}

.row-pills {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    margin-left: auto;
    flex-shrink: 0;
}

.inline-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.05rem 0.4rem;
    border-radius: 4px;
    border: 1px solid var(--surface-border);
    background: transparent;
    color: var(--text-color-secondary);
    font-size: 0.72rem;
    cursor: pointer;
}

.inline-pill:hover,
.inline-pill.active {
    border-color: var(--primary-color);
    color: var(--primary-color);
}

.trace-pill {
    border-color: rgba(239, 68, 68, 0.45);
    color: var(--red-400, #f87171);
}

.json-block,
.stack-block {
    margin: 0.3rem 0 0.25rem 3.2rem;
    padding: 0.45rem 0.65rem;
    border-radius: 5px;
    background-color: rgba(0, 0, 0, 0.24);
    font-size: 0.78rem;
    white-space: pre-wrap;
    word-break: break-word;
    overflow-x: auto;
}

.stack-block {
    border-left: 2px solid var(--red-500, #ef4444);
}

.event-marker {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
    padding: 0.35rem 0.75rem;
    margin: 0.2rem 0;
    font-family: var(--vscode-font-family, sans-serif);
    font-size: 0.78rem;
    border-top: 1px dashed var(--surface-border);
    border-bottom: 1px dashed var(--surface-border);
}

.event-marker.event-warning {
    background-color: rgba(245, 158, 11, 0.14);
    border-color: rgba(245, 158, 11, 0.45);
}

.event-marker.event-normal {
    background-color: rgba(59, 130, 246, 0.1);
    border-color: rgba(59, 130, 246, 0.35);
}

.event-time {
    font-family: monospace;
    color: var(--text-color-secondary);
}

.event-count {
    font-size: 0.72rem;
    color: var(--text-color-secondary);
}

.event-msg {
    word-break: break-word;
}

.ace-wrapper {
    border: 1px solid var(--surface-border);
    border-radius: 6px;
    overflow: hidden;
}
</style>

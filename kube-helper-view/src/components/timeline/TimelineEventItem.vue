<template>
    <div
        class="timeline-event-row"
        :class="`type-${(event.eventType || 'NORMAL').toLowerCase()}`"
        role="button"
        tabindex="0"
        @click="$emit('navigate', event)"
        @keydown.enter="$emit('navigate', event)"
    >
        <div class="event-top-row">
            <span class="event-badge" :class="`badge-${(event.eventType || 'NORMAL').toLowerCase()}`">
                {{ event.eventType === 'WARNING' ? 'WARN' : event.eventType === 'DELETED' ? 'DEL' : 'INFO' }}
            </span>
            <span class="event-resource" :title="`${event.resourceKind}/${event.resourceName}`">
                {{ event.resourceKind }}/{{ event.resourceName }}
            </span>
            <span class="event-time" :title="getAbsoluteTimestamp(event.timestamp)">
                {{ formatTimestamp(event.timestamp) }}
            </span>
        </div>

        <div v-if="event.reason || event.namespace" class="event-meta-row">
            <span v-if="event.reason" class="event-reason">{{ event.reason }}</span>
            <span v-if="event.namespace" class="event-ns">{{ event.namespace }}</span>
        </div>

        <p
            v-if="event.message"
            class="event-message"
            :class="{ clamped: !expanded && isLongMessage }"
            :title="!expanded && isLongMessage ? event.message : undefined"
        >
            {{ event.message }}
        </p>

        <div v-if="isLongMessage || event.diff" class="event-footer-row">
            <span v-if="event.diff" class="event-diff">{{ formatDiff(event.diff) }}</span>
            <button
                v-if="isLongMessage"
                type="button"
                class="expand-btn"
                @click.stop="expanded = !expanded"
            >
                {{ expanded ? 'Show less' : 'Show more' }}
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { TimelineEvent } from '../../types/timeline.types';
import { formatTimestamp, formatDiff, getAbsoluteTimestamp } from '../../utils/eventFormatter';

const props = defineProps<{
    event: TimelineEvent;
}>();

defineEmits<{
    navigate: [event: TimelineEvent];
}>();

const expanded = ref(false);
const isLongMessage = computed(() => (props.event.message?.length || 0) > 110);
</script>

<style scoped>
.timeline-event-row {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 0.45rem 0.6rem;
    border-radius: 6px;
    border: 1px solid var(--surface-border);
    border-left: 3px solid var(--p-sky-500, #0ea5e9);
    background-color: var(--surface-card);
    cursor: pointer;
    transition: background-color 0.15s ease, border-color 0.15s ease;
    font-family: var(--vscode-font-family, inherit);
}

.timeline-event-row.type-warning {
    border-left-color: var(--p-amber-400, #fbbf24);
}

.timeline-event-row.type-deleted {
    border-left-color: var(--p-red-400, #f87171);
}

.timeline-event-row:hover {
    background-color: var(--surface-hover);
    border-color: var(--p-surface-500, rgba(148, 163, 184, 0.45));
}

.event-top-row {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    min-width: 0;
}

.event-badge {
    flex-shrink: 0;
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    padding: 0.1rem 0.32rem;
    border-radius: 4px;
    line-height: 1.25;
    background-color: rgba(56, 189, 248, 0.14);
    color: var(--p-sky-400, #38bdf8);
}

.event-badge.badge-warning {
    background-color: rgba(251, 191, 36, 0.16);
    color: var(--p-amber-400, #fbbf24);
}

.event-badge.badge-deleted {
    background-color: rgba(248, 113, 113, 0.16);
    color: var(--p-red-400, #f87171);
}

.event-resource {
    flex: 1 1 0%;
    min-width: 0;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-color);
    overflow-wrap: anywhere;
    word-break: break-word;
    line-height: 1.3;
}

.timeline-event-row:hover .event-resource {
    color: var(--p-primary-color);
}

.event-time {
    flex-shrink: 0;
    font-size: 0.7rem;
    color: var(--text-color-secondary);
    white-space: nowrap;
    margin-left: auto;
    line-height: 1.35;
}

.event-meta-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin-top: 0.25rem;
    min-width: 0;
}

.event-reason {
    font-size: 0.72rem;
    font-weight: 500;
    color: var(--text-color-secondary);
    overflow-wrap: anywhere;
}

.event-ns {
    font-size: 0.68rem;
    padding: 0.05rem 0.35rem;
    border-radius: 4px;
    background-color: var(--surface-ground);
    border: 1px solid var(--surface-border);
    color: var(--text-color-secondary);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.event-message {
    margin: 0.3rem 0 0;
    font-size: 0.76rem;
    line-height: 1.38;
    color: var(--text-color);
    opacity: 0.9;
    overflow-wrap: anywhere;
    word-break: break-word;
}

.event-message.clamped {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.event-footer-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: 0.25rem;
    min-width: 0;
}

.event-diff {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.72rem;
    background-color: var(--surface-ground);
    padding: 0.1rem 0.35rem;
    border-radius: 4px;
    color: var(--text-color-secondary);
    overflow-wrap: anywhere;
    min-width: 0;
}

.expand-btn {
    margin-left: auto;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--p-primary-color);
    font-size: 0.7rem;
    cursor: pointer;
    flex-shrink: 0;
}

.expand-btn:hover {
    text-decoration: underline;
}
</style>

import { spawn, ChildProcess } from 'child_process';
import * as vscode from 'vscode';
import { randomUUID } from 'crypto';
import { TimelineEvent, K8sEvent, WatchEvent } from '../types/timeline.types';
import { postPushEvent } from '../rpc/rpcHandler';
import { JsonStreamParser } from './jsonStreamParser';
import { logger } from './logger';
import { terminateProcess } from './processKiller';

const BASE_RECONNECT_DELAY_MS = 1000;
const MAX_RECONNECT_DELAY_MS = 30000;
const FORCE_KILL_DELAY_MS = 5000;

/**
 * EventWatcher - Singleton service per context to watch Kubernetes events.
 * Manages kubectl watch processes with reconnect/backoff and broadcasts events to subscribed panels.
 */
export class EventWatcher {
    private static instances = new Map<string, EventWatcher>();

    private watchProcess?: ChildProcess;
    private panels = new Set<vscode.WebviewPanel>();
    private eventBuffer: TimelineEvent[] = [];
    private maxEvents: number;
    private context: string;
    private jsonParser: JsonStreamParser;

    private stopped = false;
    private reconnectTimer?: ReturnType<typeof setTimeout>;
    private reconnectAttempt = 0;
    private lastResourceVersion?: string;
    private sawTooOldResourceVersion = false;

    private constructor(context: string) {
        this.context = context;
        const config = vscode.workspace.getConfiguration('kubeHelper');
        this.maxEvents = config.get<number>('timeline.maxEvents') || 1000;
        this.jsonParser = this.createJsonParser();
    }

    private createJsonParser(): JsonStreamParser {
        return new JsonStreamParser((err) => {
            logger.error('JsonStreamParser', 'Failed to parse extracted JSON', err);
        });
    }

    /**
     * Get singleton instance for a context
     */
    static getInstance(context: string): EventWatcher {
        if (!this.instances.has(context)) {
            this.instances.set(context, new EventWatcher(context));
        }
        return this.instances.get(context)!;
    }

    /**
     * Stop and dispose all active EventWatcher instances (e.g. on extension deactivate)
     */
    static disposeAll(): void {
        for (const watcher of this.instances.values()) {
            watcher.stop();
        }
        this.instances.clear();
    }

    /**
     * Subscribe a panel to receive events
     */
    subscribe(panel: vscode.WebviewPanel): void {
        this.panels.add(panel);

        // Start watcher if first subscriber
        if (this.panels.size === 1) {
            this.start();
        }

        // Send buffered events to new subscriber
        postPushEvent(panel.webview, 'timelineEventsSnapshot', this.eventBuffer);

        // Cleanup on panel disposal
        panel.onDidDispose(() => {
            this.unsubscribe(panel);
        });
    }

    /**
     * Unsubscribe a panel
     */
    private unsubscribe(panel: vscode.WebviewPanel): void {
        this.panels.delete(panel);

        // Stop watcher if last panel closed
        if (this.panels.size === 0) {
            this.stop();
            EventWatcher.instances.delete(this.context);
        }
    }

    /**
     * Start watching Kubernetes events
     */
    private start(): void {
        if (this.watchProcess) {
            return;
        }

        this.stopped = false;
        this.sawTooOldResourceVersion = false;

        logger.info('EventWatcher', `Starting event watch for context: ${this.context}`);

        const args = [
            'get', 'events',
            '--all-namespaces',
            '--watch',
            '--output-watch-events',
            '-o', 'json',
            '--context', this.context,
        ];
        if (this.lastResourceVersion) {
            args.push('--resource-version', this.lastResourceVersion);
        }

        const proc = spawn('kubectl', args);
        this.watchProcess = proc;

        proc.stdout?.on('data', (data: Buffer) => {
            this.reconnectAttempt = 0;
            this.handleWatchData(data);
        });

        proc.stderr?.on('data', (data: Buffer) => {
            const msg = data.toString();
            if (msg.includes('too old resource version') || msg.includes('410')) {
                this.sawTooOldResourceVersion = true;
            }
            logger.error('EventWatcher', `Watch stderr: ${msg}`);
        });

        proc.on('exit', (code) => {
            logger.info('EventWatcher', `Process exited with code ${code}`);
            if (this.watchProcess === proc) {
                this.watchProcess = undefined;
            }

            if (!this.stopped && this.panels.size > 0) {
                this.scheduleReconnect();
            }
        });
    }

    private scheduleReconnect(): void {
        if (this.reconnectTimer) {
            return;
        }
        if (this.sawTooOldResourceVersion) {
            this.lastResourceVersion = undefined;
        }
        const delay = Math.min(
            MAX_RECONNECT_DELAY_MS,
            BASE_RECONNECT_DELAY_MS * Math.pow(2, this.reconnectAttempt)
        );
        this.reconnectAttempt++;
        logger.info('EventWatcher', `Reconnecting in ${delay}ms (attempt ${this.reconnectAttempt})`);
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = undefined;
            if (!this.stopped && this.panels.size > 0) {
                this.start();
            }
        }, delay);
    }

    /**
     * Stop watching and cleanup
     */
    private stop(): void {
        logger.info('EventWatcher', `Stopping event watch for context: ${this.context}`);
        this.stopped = true;

        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = undefined;
        }

        const proc = this.watchProcess;
        this.watchProcess = undefined;

        if (proc) {
            terminateProcess(proc, {
                graceMs: FORCE_KILL_DELAY_MS,
                onForceKill: () => {
                    logger.warn('EventWatcher', `Force killing watch process (SIGKILL) for context: ${this.context}`);
                },
            });
        }

        // Clear buffers
        this.jsonParser = this.createJsonParser();
        this.eventBuffer = [];
        this.lastResourceVersion = undefined;
    }

    /**
     * Handle incoming data from kubectl watch
     */
    private handleWatchData(data: Buffer): void {
        this.jsonParser.append(data.toString());

        let parsed: any;
        while ((parsed = this.jsonParser.extractNext()) !== null) {
            try {
                // Handle initial EventList (kubectl outputs this first)
                if (parsed.kind === 'EventList' && parsed.items) {
                    if (parsed.metadata?.resourceVersion) {
                        this.lastResourceVersion = String(parsed.metadata.resourceVersion);
                    }
                    logger.info('EventWatcher', `Received initial EventList with ${parsed.items.length} events`);
                    for (const event of parsed.items) {
                        if (event?.metadata?.resourceVersion) {
                            this.lastResourceVersion = String(event.metadata.resourceVersion);
                        }
                        const watchEvent: WatchEvent<K8sEvent> = {
                            type: 'ADDED',
                            object: event,
                        };
                        const timelineEvent = this.convertToTimelineEvent(watchEvent);
                        this.addEvent(timelineEvent);
                    }
                } else if (parsed.type && parsed.object) {
                    if (parsed.object?.metadata?.resourceVersion) {
                        this.lastResourceVersion = String(parsed.object.metadata.resourceVersion);
                    }
                    const watchEvent: WatchEvent<K8sEvent> = parsed;
                    const timelineEvent = this.convertToTimelineEvent(watchEvent);
                    this.addEvent(timelineEvent);
                } else if (parsed.kind === 'Event') {
                    if (parsed.metadata?.resourceVersion) {
                        this.lastResourceVersion = String(parsed.metadata.resourceVersion);
                    }
                    const watchEvent: WatchEvent<K8sEvent> = {
                        type: 'ADDED',
                        object: parsed,
                    };
                    const timelineEvent = this.convertToTimelineEvent(watchEvent);
                    this.addEvent(timelineEvent);
                } else {
                    logger.warn('EventWatcher', `Unknown event format. Kind: ${String(parsed.kind)}, Keys: ${Object.keys(parsed).join(', ')}`);
                }
            } catch (e) {
                logger.error('EventWatcher', 'Failed to process event', e);
            }
        }
    }

    /**
     * Convert Kubernetes event to Timeline event
     */
    private convertToTimelineEvent(watchEvent: WatchEvent<K8sEvent>): TimelineEvent {
        const k8sEvent = watchEvent.object;
        const eventType =
            watchEvent.type === 'DELETED'
                ? 'DELETED'
                : k8sEvent.type === 'Warning'
                  ? 'WARNING'
                  : 'NORMAL';

        return {
            id: randomUUID(),
            timestamp: k8sEvent.lastTimestamp || k8sEvent.firstTimestamp || k8sEvent.metadata.creationTimestamp,
            type: 'EVENT',
            eventType,
            resourceKind: k8sEvent.involvedObject.kind,
            resourceName: k8sEvent.involvedObject.name,
            namespace: k8sEvent.involvedObject.namespace || k8sEvent.metadata.namespace,
            message: k8sEvent.message,
            reason: k8sEvent.reason,
            source: k8sEvent.source?.component,
        };
    }

    /**
     * Add event to buffer and broadcast
     */
    private addEvent(event: TimelineEvent): void {
        this.eventBuffer.push(event);
        if (this.eventBuffer.length > this.maxEvents) {
            this.eventBuffer.shift();
        }

        this.broadcastEvent(event);
    }

    /**
     * Broadcast event to all subscribed panels
     */
    private broadcastEvent(event: TimelineEvent): void {
        this.panels.forEach((panel) => {
            try {
                postPushEvent(panel.webview, 'timelineEventNew', event);
            } catch (e) {
                logger.error('EventWatcher', 'Failed to send event to panel', e);
            }
        });
    }

    /**
     * Get all buffered events
     */
    getEvents(): TimelineEvent[] {
        return [...this.eventBuffer];
    }

    /**
     * Clear all events
     */
    clearEvents(): void {
        this.eventBuffer = [];
    }
}

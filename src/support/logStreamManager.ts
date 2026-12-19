import { ChildProcess, spawn } from 'child_process';
import { randomUUID } from 'crypto';
import * as vscode from 'vscode';
import { postPushEvent } from '../rpc/rpcHandler';
import { logger } from './logger';
import { terminateProcess } from './processKiller';

const FORCE_KILL_GRACE_MS = 2000;

export interface StartLogStreamParams {
    resourceType?: string;
    name?: string;
    labelSelector?: string;
    container?: string;
    namespace?: string;
    context?: string;
    previous?: boolean;
    allContainers?: boolean;
    timestamps?: boolean;
    tailLines?: number;
}

interface ManagedLogStream {
    streamId: string;
    webview: vscode.Webview;
    process: ChildProcess;
    stopped: boolean;
}

export class LogStreamManager implements vscode.Disposable {
    private streams = new Map<string, ManagedLogStream>();

    startStream(webview: vscode.Webview, params: StartLogStreamParams): string {
        const streamId = randomUUID();
        const args = ['logs', '-f'];

        if (params.labelSelector) {
            args.push('-l', params.labelSelector, '--prefix=true');
        } else if (params.name) {
            const target =
                params.resourceType && params.resourceType.toLowerCase() !== 'pod'
                    ? `${params.resourceType}/${params.name}`
                    : params.name;
            args.push(target);
        }

        if (params.container) {
            args.push('-c', params.container);
        }
        if (params.previous) {
            args.push('--previous');
        }
        if (params.allContainers) {
            args.push('--all-containers=true');
        }
        if (params.timestamps) {
            args.push('--timestamps');
        }
        if (params.tailLines !== undefined) {
            args.push(`--tail=${params.tailLines}`);
        }
        if (params.namespace) {
            args.push('-n', params.namespace);
        }
        if (params.context) {
            args.push('--context', params.context);
        }

        const proc = spawn('kubectl', args);
        const managed: ManagedLogStream = {
            streamId,
            webview,
            process: proc,
            stopped: false,
        };
        this.streams.set(streamId, managed);
        logger.info('LogStreamManager', `Started log stream ${streamId}: kubectl ${args.join(' ')}`);

        const emitChunk = (chunk: Buffer) => {
            if (managed.stopped) {
                return;
            }
            try {
                postPushEvent(webview, 'logStreamChunk', {
                    streamId,
                    chunk: chunk.toString(),
                });
            } catch (_err) {
                this.stopStream(streamId);
            }
        };

        proc.stdout?.on('data', emitChunk);
        proc.stderr?.on('data', emitChunk);

        proc.on('error', (err) => {
            logger.error('LogStreamManager', `Log stream ${streamId} error`, err);
            if (!managed.stopped) {
                this.streams.delete(streamId);
                try {
                    postPushEvent(webview, 'logStreamClosed', {
                        streamId,
                        code: null,
                        error: err.message,
                    });
                } catch (_e) {
                    // ignore if webview is already disposed
                }
            }
        });

        proc.on('exit', (code) => {
            this.streams.delete(streamId);
            if (!managed.stopped) {
                try {
                    postPushEvent(webview, 'logStreamClosed', {
                        streamId,
                        code,
                    });
                } catch (_e) {
                    // ignore if webview is already disposed
                }
            }
        });

        return streamId;
    }

    stopStream(streamId: string): void {
        const managed = this.streams.get(streamId);
        if (!managed) {
            return;
        }
        managed.stopped = true;
        this.streams.delete(streamId);
        logger.info('LogStreamManager', `Stopping log stream ${streamId}`);
        terminateProcess(managed.process, {
            graceMs: FORCE_KILL_GRACE_MS,
            onForceKill: () => {
                logger.warn(
                    'LogStreamManager',
                    `Log stream ${streamId} did not exit after SIGTERM; sending SIGKILL`
                );
            },
        });
    }

    stopForWebview(webview: vscode.Webview): void {
        for (const [id, entry] of this.streams.entries()) {
            if (entry.webview === webview) {
                this.stopStream(id);
            }
        }
    }

    disposeAll(): void {
        const ids = Array.from(this.streams.keys());
        for (const id of ids) {
            this.stopStream(id);
        }
    }

    dispose(): void {
        this.disposeAll();
    }
}

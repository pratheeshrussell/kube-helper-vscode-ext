import { ChildProcess, spawn } from 'child_process';
import { randomUUID } from 'crypto';
import * as vscode from 'vscode';
import { PortForwardInfo } from '../../common/rpcTypes';
import { logger } from './logger';
import { terminateProcess } from './processKiller';

const FORCE_KILL_GRACE_MS = 2000;

interface ManagedPortForward {
    info: PortForwardInfo;
    process: ChildProcess;
}

export interface StartPortForwardParams {
    context?: string;
    namespace?: string;
    target: string;
    localPort: number;
    remotePort: number;
}

export class PortForwardManager implements vscode.Disposable {
    private forwards = new Map<string, ManagedPortForward>();
    private readonly _onDidChange = new vscode.EventEmitter<PortForwardInfo[]>();
    readonly onDidChange: vscode.Event<PortForwardInfo[]> = this._onDidChange.event;
    private statusBarItem: vscode.StatusBarItem;

    constructor() {
        this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
        this.statusBarItem.command = 'kube-helper.manage-port-forwards';
        this.updateStatusBar();
    }

    start(params: StartPortForwardParams): PortForwardInfo {
        const id = randomUUID();
        const args = ['port-forward', params.target, `${params.localPort}:${params.remotePort}`];
        if (params.namespace) {
            args.push('-n', params.namespace);
        }
        if (params.context) {
            args.push('--context', params.context);
        }

        const info: PortForwardInfo = {
            id,
            context: params.context,
            namespace: params.namespace,
            target: params.target,
            localPort: params.localPort,
            remotePort: params.remotePort,
            status: 'starting',
        };

        const proc = spawn('kubectl', args);
        const managed: ManagedPortForward = { info, process: proc };
        this.forwards.set(id, managed);
        logger.info(
            'PortForwardManager',
            `Starting port-forward localhost:${params.localPort} -> ${params.target}:${params.remotePort} (ns=${params.namespace || 'default'}, ctx=${params.context || 'current'})`
        );

        proc.stdout?.on('data', (chunk: Buffer) => {
            const text = chunk.toString();
            if (text.includes('Forwarding from') && managed.info.status === 'starting') {
                managed.info.status = 'running';
                logger.info(
                    'PortForwardManager',
                    `Active port-forward localhost:${params.localPort} -> ${params.target}:${params.remotePort}`
                );
                this.notifyChanged();
            }
        });

        proc.stderr?.on('data', (chunk: Buffer) => {
            const msg = chunk.toString().trim();
            if (msg) {
                managed.info.error = msg;
                if (managed.info.status !== 'running') {
                    managed.info.status = 'error';
                }
                logger.warn(
                    'PortForwardManager',
                    `Port-forward ${params.target} (${params.localPort}:${params.remotePort}) stderr: ${msg}`
                );
                this.notifyChanged();
            }
        });

        proc.on('error', (err) => {
            managed.info.status = 'error';
            managed.info.error = err.message;
            logger.error(
                'PortForwardManager',
                `Port-forward ${params.target} (${params.localPort}:${params.remotePort}) spawn error`,
                err
            );
            this.notifyChanged();
        });

        proc.on('exit', (code, signal) => {
            const existing = this.forwards.get(id);
            if (!existing) {
                return;
            }
            if (code !== 0 && code !== null && existing.info.status !== 'stopped') {
                logger.warn(
                    'PortForwardManager',
                    `Port-forward ${params.target} (${params.localPort}:${params.remotePort}) exited unexpectedly (code=${code}, signal=${signal || 'none'}): ${existing.info.error || 'no stderr'}`
                );
                vscode.window.showWarningMessage(
                    `Port-forward ${params.target} (${params.localPort}:${params.remotePort}) exited: ${
                        existing.info.error || `code ${code}`
                    }`
                );
            } else {
                logger.info(
                    'PortForwardManager',
                    `Port-forward ${params.target} (${params.localPort}:${params.remotePort}) exited (code=${code ?? 'null'}, signal=${signal || 'none'})`
                );
            }
            this.forwards.delete(id);
            this.notifyChanged();
        });

        this.notifyChanged();
        return { ...info };
    }

    stop(id: string): void {
        const managed = this.forwards.get(id);
        if (!managed) {
            return;
        }
        const { target, localPort, remotePort } = managed.info;
        managed.info.status = 'stopped';
        this.forwards.delete(id);
        logger.info('PortForwardManager', `Stopping port-forward localhost:${localPort} -> ${target}:${remotePort}`);
        terminateProcess(managed.process, {
            graceMs: FORCE_KILL_GRACE_MS,
            onForceKill: () => {
                logger.warn(
                    'PortForwardManager',
                    `Port-forward localhost:${localPort} -> ${target}:${remotePort} did not exit after SIGTERM; sending SIGKILL`
                );
            },
        });
        this.notifyChanged();
    }

    stopAll(): void {
        const ids = Array.from(this.forwards.keys());
        for (const id of ids) {
            this.stop(id);
        }
    }

    list(): PortForwardInfo[] {
        return Array.from(this.forwards.values()).map((entry) => ({ ...entry.info }));
    }

    private notifyChanged(): void {
        this.updateStatusBar();
        this._onDidChange.fire(this.list());
    }

    private updateStatusBar(): void {
        const count = this.forwards.size;
        if (count > 0) {
            this.statusBarItem.text = `$(plug) ${count} Port Forward${count === 1 ? '' : 's'}`;
            this.statusBarItem.tooltip = 'Click to manage active Kubernetes port forwards';
            this.statusBarItem.show();
        } else {
            this.statusBarItem.hide();
        }
    }

    dispose(): void {
        this.stopAll();
        this.statusBarItem.dispose();
        this._onDidChange.dispose();
    }
}

export async function showPortForwardQuickPick(manager: PortForwardManager): Promise<void> {
    const active = manager.list();
    if (active.length === 0) {
        vscode.window.showInformationMessage('No active port forwards.');
        return;
    }

    interface ForwardQuickPickItem extends vscode.QuickPickItem {
        forwardId?: string;
        action?: 'stopAll';
        localPort?: number;
    }

    const items: ForwardQuickPickItem[] = active.map((pf) => ({
        label: `$(plug) localhost:${pf.localPort} -> ${pf.target}:${pf.remotePort}`,
        description: `${pf.namespace || 'default'} (${pf.status})`,
        detail: pf.context ? `Context: ${pf.context}` : undefined,
        forwardId: pf.id,
        localPort: pf.localPort,
    }));

    if (active.length > 1) {
        items.push({
            label: '$(stop-circle) Stop All Port Forwards',
            action: 'stopAll',
        });
    }

    const picked = await vscode.window.showQuickPick(items, {
        placeHolder: 'Select an active port forward to manage',
    });

    if (!picked) {
        return;
    }

    if (picked.action === 'stopAll') {
        manager.stopAll();
        return;
    }

    if (!picked.forwardId || !picked.localPort) {
        return;
    }

    const action = await vscode.window.showQuickPick(
        [
            { label: '$(globe) Open in Browser', id: 'open' },
            { label: '$(copy) Copy Local URL', id: 'copy' },
            { label: '$(stop) Stop Port Forward', id: 'stop' },
        ],
        { placeHolder: `Manage localhost:${picked.localPort}` }
    );

    if (!action) {
        return;
    }

    const url = `http://localhost:${picked.localPort}`;
    if (action.id === 'open') {
        await vscode.env.openExternal(vscode.Uri.parse(url));
    } else if (action.id === 'copy') {
        await vscode.env.clipboard.writeText(url);
        vscode.window.showInformationMessage(`Copied ${url}`);
    } else if (action.id === 'stop') {
        manager.stop(picked.forwardId);
    }
}

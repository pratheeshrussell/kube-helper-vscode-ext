import { execFile } from 'child_process';
import { promisify } from 'util';
import * as vscode from 'vscode';
import { HelmRelease, HelmRevision } from '../../common/rpcTypes';
import { KubeResult } from '../k8s/kubeClient';

const execFileAsync = promisify(execFile);

export class HelmService {
    private getMaxBufferBytes(): number {
        const config = vscode.workspace.getConfiguration('kubeHelper');
        const maxBufferMB = config.get<number>('command.maxBuffer') || 50;
        return 1024 * 1024 * maxBufferMB;
    }

    private async execHelm(args: string[]): Promise<KubeResult<string>> {
        try {
            const { stdout, stderr } = await execFileAsync('helm', args, {
                maxBuffer: this.getMaxBufferBytes(),
            });
            const trimmedStderr = stderr ? stderr.trim() : '';
            return {
                ok: true,
                data: stdout.trim(),
                warnings: trimmedStderr.length > 0 ? trimmedStderr : undefined,
            };
        } catch (error: any) {
            const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : '';
            const message = stderr || (error instanceof Error ? error.message : String(error));
            return {
                ok: false,
                error: message,
            };
        }
    }

    private async execHelmJson<T>(args: string[]): Promise<KubeResult<T>> {
        const res = await this.execHelm(args);
        if (!res.ok) {
            return {
                ok: false,
                error: res.error,
                warnings: res.warnings,
            };
        }
        try {
            const parsed = JSON.parse(res.data || '[]') as T;
            return {
                ok: true,
                data: parsed,
                warnings: res.warnings,
            };
        } catch (err) {
            return {
                ok: false,
                error: `Failed to parse helm JSON output: ${
                    err instanceof Error ? err.message : String(err)
                }`,
            };
        }
    }

    private appendScopeArgs(
        args: string[],
        context?: string,
        namespace?: string,
        allowAllNamespaces = false
    ): void {
        if (namespace) {
            args.push('-n', namespace);
        } else if (allowAllNamespaces) {
            args.push('--all-namespaces');
        }
        if (context) {
            args.push('--kube-context', context);
        }
    }

    async listReleases(params: {
        context?: string;
        namespace?: string;
    }): Promise<KubeResult<HelmRelease[]>> {
        const args = ['list', '-o', 'json'];
        this.appendScopeArgs(args, params.context, params.namespace, true);
        return this.execHelmJson<HelmRelease[]>(args);
    }

    async getHistory(params: {
        release: string;
        namespace: string;
        context?: string;
    }): Promise<KubeResult<HelmRevision[]>> {
        const args = ['history', params.release, '-o', 'json'];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execHelmJson<HelmRevision[]>(args);
    }

    async getValues(params: {
        release: string;
        namespace: string;
        context?: string;
        revision?: number;
    }): Promise<KubeResult<string>> {
        const args = ['get', 'values', params.release];
        if (params.revision !== undefined) {
            args.push('--revision', String(params.revision));
        }
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execHelm(args);
    }

    async getManifest(params: {
        release: string;
        namespace: string;
        context?: string;
        revision?: number;
    }): Promise<KubeResult<string>> {
        const args = ['get', 'manifest', params.release];
        if (params.revision !== undefined) {
            args.push('--revision', String(params.revision));
        }
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execHelm(args);
    }

    async rollback(params: {
        release: string;
        revision: number;
        namespace: string;
        context?: string;
    }): Promise<KubeResult<string>> {
        const args = ['rollback', params.release, String(params.revision)];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execHelm(args);
    }
}

export const defaultHelmService = new HelmService();

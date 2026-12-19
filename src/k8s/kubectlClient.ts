import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import * as vscode from 'vscode';
import {
    AnnotateResourceParams,
    ApplyManifestParams,
    ClusterStats,
    DeleteResourceParams,
    DescribeResourceParams,
    GetGraphResourcesParams,
    GetLogsParams,
    GetResourceParams,
    KubeClient,
    KubeResult,
    ListResourcesParams,
    PatchResourceParams,
    RolloutRestartParams,
    ScaleWorkloadParams,
} from './kubeClient';
import { emptyClusterStats, parseClusterStats } from './statsParser';
import { parseNodeMetricsOutput, parsePodMetricsOutput } from './metricsParser';
import { NodeMetricItem, PodMetricItem } from '../../common/rpcTypes';
import { logger } from '../support/logger';

const execFileAsync = promisify(execFile);

const DEFAULT_GRAPH_CONCURRENCY = 6;

async function mapWithConcurrency<T, R>(
    items: T[],
    limit: number,
    fn: (item: T) => Promise<R>
): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let nextIndex = 0;
    const workerCount = Math.max(1, Math.min(limit, items.length));

    const workers = Array.from({ length: workerCount }, async () => {
        while (nextIndex < items.length) {
            const currentIndex = nextIndex;
            nextIndex++;
            results[currentIndex] = await fn(items[currentIndex]);
        }
    });

    await Promise.all(workers);
    return results;
}

export class KubectlClient implements KubeClient {
    private getMaxBufferBytes(): number {
        const config = vscode.workspace.getConfiguration('kubeHelper');
        const maxBufferMB = config.get<number>('command.maxBuffer') || 50;
        return 1024 * 1024 * maxBufferMB;
    }

    private async execKubectl(args: string[]): Promise<KubeResult<string>> {
        try {
            const { stdout, stderr } = await execFileAsync('kubectl', args, {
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
            if (error?.code === 'ENOENT') {
                logger.error('KubectlClient', 'kubectl binary not found in PATH', error);
            }
            return {
                ok: false,
                error: message,
            };
        }
    }

    private async execKubectlJson<T = any>(args: string[]): Promise<KubeResult<T>> {
        const res = await this.execKubectl(args);
        if (!res.ok) {
            return {
                ok: false,
                error: res.error,
                warnings: res.warnings,
            };
        }
        try {
            const parsed = JSON.parse(res.data || '{}') as T;
            return {
                ok: true,
                data: parsed,
                warnings: res.warnings,
            };
        } catch (parseError) {
            return {
                ok: false,
                error: `Failed to parse kubectl JSON output: ${
                    parseError instanceof Error ? parseError.message : String(parseError)
                }`,
                warnings: res.warnings,
            };
        }
    }

    private appendScopeArgs(
        args: string[],
        context?: string,
        namespace?: string,
        allowAllNamespaces = true
    ): void {
        if (namespace) {
            args.push('-n', namespace);
        } else if (allowAllNamespaces) {
            args.push('--all-namespaces');
        }
        if (context) {
            args.push('--context', context);
        }
    }

    async getConfig(): Promise<KubeResult<any>> {
        return this.execKubectlJson(['config', 'view', '-o', 'json']);
    }

    async setDefaultContext(contextName: string): Promise<KubeResult<string>> {
        return this.execKubectl(['config', 'use-context', contextName]);
    }

    async setDefaultNamespace(namespace: string): Promise<KubeResult<string>> {
        return this.execKubectl(['config', 'set-context', '--current', `--namespace=${namespace}`]);
    }

    async listResources<T = any>(params: ListResourcesParams): Promise<KubeResult<T>> {
        const args = ['get', params.resourceType];
        if (params.fieldSelector) {
            args.push('--field-selector', params.fieldSelector);
        }
        if (params.labelSelector) {
            args.push('--selector', params.labelSelector);
        }
        this.appendScopeArgs(args, params.context, params.namespace, true);
        args.push('-o', 'json');
        return this.execKubectlJson<T>(args);
    }

    async getResource<T = any>(params: GetResourceParams): Promise<KubeResult<T>> {
        const output = params.output || 'json';
        const args = ['get', params.resourceType, params.name];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        args.push('-o', output);
        if (output === 'yaml') {
            return this.execKubectl(args) as Promise<KubeResult<T>>;
        }
        return this.execKubectlJson<T>(args);
    }

    async describeResource(params: DescribeResourceParams): Promise<KubeResult<string>> {
        const args = ['describe', params.resourceType, params.name];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execKubectl(args);
    }

    async deleteResource(params: DeleteResourceParams): Promise<KubeResult<string>> {
        const args = ['delete', params.resourceType, params.name];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execKubectl(args);
    }

    async getLogs(params: GetLogsParams): Promise<KubeResult<string>> {
        const target =
            params.resourceType && params.resourceType.toLowerCase() !== 'pod'
                ? `${params.resourceType}/${params.name}`
                : params.name;
        const args = ['logs', target];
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
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execKubectl(args);
    }

    async listApiResources(params: {
        context?: string;
        namespaced?: boolean;
    }): Promise<KubeResult<string[]>> {
        const args = ['api-resources', '-o', 'name'];
        if (params.namespaced !== undefined) {
            args.push(`--namespaced=${params.namespaced}`);
        }
        if (params.context) {
            args.push('--context', params.context);
        }
        const res = await this.execKubectl(args);
        if (!res.ok) {
            return {
                ok: false,
                error: res.error,
                warnings: res.warnings,
            };
        }
        const resourceTypes = (res.data || '').split(/\s+/).filter(Boolean);
        return {
            ok: true,
            data: resourceTypes,
            warnings: res.warnings,
        };
    }

    async getClusterStats(context: string): Promise<ClusterStats> {
        const args = [
            'get',
            'pods,nodes,deployments,statefulsets,daemonsets,jobs,persistentvolumeclaims,services',
            '--all-namespaces',
            '-o',
            'json',
        ];
        if (context) {
            args.push('--context', context);
        }
        const res = await this.execKubectlJson<{ items?: any[] }>(args);
        if (!res.ok || !res.data) {
            logger.error('KubectlClient', 'Failed to fetch cluster stats', res.error);
            return emptyClusterStats();
        }
        return parseClusterStats(res.data.items || []);
    }

    async getNodeMetrics(context: string): Promise<KubeResult<NodeMetricItem[]>> {
        const args = ['top', 'nodes', '--no-headers'];
        if (context) {
            args.push('--context', context);
        }
        const res = await this.execKubectl(args);
        if (!res.ok) {
            return { ok: false, error: res.error, warnings: res.warnings };
        }
        return {
            ok: true,
            data: parseNodeMetricsOutput(res.data || ''),
            warnings: res.warnings,
        };
    }

    async getPodMetrics(params: {
        context: string;
        namespace?: string;
    }): Promise<KubeResult<PodMetricItem[]>> {
        const hasNamespaceColumn = !params.namespace;
        const args = ['top', 'pods', '--no-headers'];
        this.appendScopeArgs(args, params.context, params.namespace, true);
        const res = await this.execKubectl(args);
        if (!res.ok) {
            return { ok: false, error: res.error, warnings: res.warnings };
        }
        return {
            ok: true,
            data: parsePodMetricsOutput(res.data || '', hasNamespaceColumn, params.namespace || 'default'),
            warnings: res.warnings,
        };
    }

    async getGraphResources(params: GetGraphResourcesParams): Promise<Record<string, any>> {
        const apiRes = await this.listApiResources({
            context: params.context,
            namespaced: true,
        });
        if (!apiRes.ok || !apiRes.data || apiRes.data.length === 0) {
            return {};
        }

        const resourceTypes = apiRes.data;
        const concurrency = params.concurrency ?? DEFAULT_GRAPH_CONCURRENCY;
        const results = await mapWithConcurrency(resourceTypes, concurrency, async (rt) => {
            const res = await this.listResources({
                resourceType: rt,
                context: params.context,
                namespace: params.namespace,
            });
            return {
                resourceType: rt,
                data: res.ok && res.data ? res.data : { items: [] },
            };
        });

        const resources: Record<string, any> = {};
        for (const entry of results) {
            resources[entry.resourceType] = entry.data;
        }
        return resources;
    }

    async checkArgoCDInstalled(context: string): Promise<boolean> {
        const args = ['get', 'crd', 'applications.argoproj.io'];
        if (context) {
            args.push('--context', context);
        }
        const res = await this.execKubectl(args);
        return res.ok;
    }

    async getArgoCDNamespace(context: string): Promise<string> {
        const secretRes = await this.listResources<{ items?: any[] }>({
            resourceType: 'secret',
            fieldSelector: 'metadata.name=argocd-initial-admin-secret',
            context,
        });
        if (secretRes.ok && secretRes.data?.items && secretRes.data.items.length > 0) {
            const ns = secretRes.data.items[0]?.metadata?.namespace;
            if (ns) {
                return ns;
            }
        }

        const res = await this.listResources<{ items?: any[] }>({
            resourceType: 'deploy',
            context,
        });
        if (!res.ok || !res.data) {
            return '';
        }
        const argoServer = (res.data.items || []).find((item: any) => {
            const name: string = item?.metadata?.name || '';
            const appLabel: string = item?.metadata?.labels?.['app.kubernetes.io/name'] || '';
            return (
                appLabel === 'argocd-server' ||
                name === 'argocd-server' ||
                name.endsWith('-argocd-server')
            );
        });
        return argoServer?.metadata?.namespace || '';
    }

    async getArgoCDAdminSecret(params: {
        context: string;
        argoNamespace: string;
    }): Promise<KubeResult<string>> {
        const args = [
            'get',
            'secret',
            'argocd-initial-admin-secret',
            '-n',
            params.argoNamespace,
        ];
        if (params.context) {
            args.push('--context', params.context);
        }
        args.push('-o', 'jsonpath={.data.password}');
        return this.execKubectl(args);
    }

    async patchResource(params: PatchResourceParams): Promise<KubeResult<string>> {
        const args = ['patch', params.resourceType, params.name];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        args.push('--type', params.patchType || 'merge', '-p', params.patch);
        return this.execKubectl(args);
    }

    async annotateResource(params: AnnotateResourceParams): Promise<KubeResult<string>> {
        const args = ['annotate', params.resourceType, params.name];
        for (const [key, value] of Object.entries(params.annotations)) {
            args.push(`${key}=${value}`);
        }
        if (params.overwrite) {
            args.push('--overwrite');
        }
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execKubectl(args);
    }

    async scaleWorkload(params: ScaleWorkloadParams): Promise<KubeResult<string>> {
        const args = [
            'scale',
            `${params.resourceType}/${params.name}`,
            `--replicas=${params.replicas}`,
        ];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execKubectl(args);
    }

    async rolloutRestart(params: RolloutRestartParams): Promise<KubeResult<string>> {
        const args = ['rollout', 'restart', `${params.resourceType}/${params.name}`];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        return this.execKubectl(args);
    }

    async applyManifest(params: ApplyManifestParams): Promise<KubeResult<string>> {
        const args = ['apply', '-f', '-'];
        if (params.dryRun) {
            args.push('--dry-run=server');
        }
        this.appendScopeArgs(args, params.context, params.namespace, false);

        return new Promise<KubeResult<string>>((resolve) => {
            const proc = spawn('kubectl', args);
            let stdout = '';
            let stderr = '';

            proc.stdout?.on('data', (chunk: Buffer) => {
                stdout += chunk.toString();
            });
            proc.stderr?.on('data', (chunk: Buffer) => {
                stderr += chunk.toString();
            });
            proc.on('error', (err) => {
                resolve({
                    ok: false,
                    error: err.message,
                });
            });
            proc.on('close', (code) => {
                const trimmedOut = stdout.trim();
                const trimmedErr = stderr.trim();
                if (code === 0) {
                    resolve({
                        ok: true,
                        data: trimmedOut,
                        warnings: trimmedErr.length > 0 ? trimmedErr : undefined,
                    });
                } else {
                    resolve({
                        ok: false,
                        error: trimmedErr || trimmedOut || `kubectl apply exited with code ${code}`,
                    });
                }
            });

            proc.stdin?.write(params.yaml);
            proc.stdin?.end();
        });
    }

    async canI(params: {
        verb: string;
        resource: string;
        namespace?: string;
        context?: string;
    }): Promise<boolean> {
        const args = ['auth', 'can-i', params.verb, params.resource];
        this.appendScopeArgs(args, params.context, params.namespace, false);
        const res = await this.execKubectl(args);
        return res.ok && (res.data || '').trim().toLowerCase() === 'yes';
    }
}

export const defaultKubeClient: KubeClient = new KubectlClient();

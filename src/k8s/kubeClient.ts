import { ClusterIssue, NodeMetricItem, PodMetricItem } from '../../common/rpcTypes';

export interface KubeResult<T> {
    ok: boolean;
    data?: T;
    error?: string;
    warnings?: string;
}

export interface ResourceIssue {
    name: string;
    namespace: string;
    reason: string;
    message: string;
}

export interface PodStats {
    total: number;
    running: number;
    failed: number;
    pending: number;
    data: {
        failed?: ResourceIssue[];
        pending?: ResourceIssue[];
    };
}

export interface NodeStats {
    total: number;
    ready: number;
    notReady: number;
}

export interface DeployStats {
    total: number;
    ready: number;
    failed: number;
}

export interface ServiceStats {
    total: number;
}

export interface ClusterStats {
    pods: PodStats;
    nodes: NodeStats;
    deployments: DeployStats;
    services: ServiceStats;
    issues: ClusterIssue[];
}

export interface ListResourcesParams {
    resourceType: string;
    context?: string;
    namespace?: string;
    fieldSelector?: string;
    labelSelector?: string;
}

export interface GetResourceParams {
    resourceType: string;
    name: string;
    context?: string;
    namespace?: string;
    output?: 'json' | 'yaml';
}

export interface DescribeResourceParams {
    resourceType: string;
    name: string;
    context?: string;
    namespace?: string;
}

export interface DeleteResourceParams {
    resourceType: string;
    name: string;
    context?: string;
    namespace?: string;
}

export interface GetLogsParams {
    resourceType?: string;
    name: string;
    container?: string;
    context?: string;
    namespace?: string;
    previous?: boolean;
    tailLines?: number;
    allContainers?: boolean;
    timestamps?: boolean;
}

export interface PatchResourceParams {
    resourceType: string;
    name: string;
    namespace?: string;
    context?: string;
    patchType?: 'merge' | 'strategic' | 'json';
    patch: string;
}

export interface AnnotateResourceParams {
    resourceType: string;
    name: string;
    namespace?: string;
    context?: string;
    annotations: Record<string, string>;
    overwrite?: boolean;
}

export interface ScaleWorkloadParams {
    resourceType: string;
    name: string;
    replicas: number;
    namespace?: string;
    context?: string;
}

export interface RolloutRestartParams {
    resourceType: string;
    name: string;
    namespace?: string;
    context?: string;
}

export interface GetGraphResourcesParams {
    context: string;
    namespace: string;
    concurrency?: number;
}

export interface ApplyManifestParams {
    yaml: string;
    context?: string;
    namespace?: string;
    dryRun?: boolean;
}

/**
 * Abstraction over Kubernetes operations so callers remain independent of
 * whether requests are fulfilled by local `kubectl` or an in-process client.
 */
export interface KubeClient {
    getConfig(): Promise<KubeResult<any>>;
    setDefaultContext(contextName: string): Promise<KubeResult<string>>;
    setDefaultNamespace(namespace: string): Promise<KubeResult<string>>;

    listResources<T = any>(params: ListResourcesParams): Promise<KubeResult<T>>;
    getResource<T = any>(params: GetResourceParams): Promise<KubeResult<T>>;
    describeResource(params: DescribeResourceParams): Promise<KubeResult<string>>;
    deleteResource(params: DeleteResourceParams): Promise<KubeResult<string>>;
    getLogs(params: GetLogsParams): Promise<KubeResult<string>>;

    listApiResources(params: { context?: string; namespaced?: boolean }): Promise<KubeResult<string[]>>;
    getClusterStats(context: string): Promise<ClusterStats>;
    getNodeMetrics(context: string): Promise<KubeResult<NodeMetricItem[]>>;
    getPodMetrics(params: { context: string; namespace?: string }): Promise<KubeResult<PodMetricItem[]>>;
    getGraphResources(params: GetGraphResourcesParams): Promise<Record<string, any>>;

    checkArgoCDInstalled(context: string): Promise<boolean>;
    getArgoCDNamespace(context: string): Promise<string>;
    getArgoCDAdminSecret(params: { context: string; argoNamespace: string }): Promise<KubeResult<string>>;

    patchResource(params: PatchResourceParams): Promise<KubeResult<string>>;
    annotateResource(params: AnnotateResourceParams): Promise<KubeResult<string>>;
    scaleWorkload(params: ScaleWorkloadParams): Promise<KubeResult<string>>;
    rolloutRestart(params: RolloutRestartParams): Promise<KubeResult<string>>;
    applyManifest(params: ApplyManifestParams): Promise<KubeResult<string>>;
    canI(params: {
        verb: string;
        resource: string;
        namespace?: string;
        context?: string;
    }): Promise<boolean>;
}

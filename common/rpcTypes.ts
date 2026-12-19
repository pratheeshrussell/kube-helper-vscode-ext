export interface PortForwardInfo {
    id: string;
    context?: string;
    namespace?: string;
    target: string;
    localPort: number;
    remotePort: number;
    status: 'starting' | 'running' | 'error' | 'stopped';
    error?: string;
}

export interface NodeMetricItem {
    name: string;
    cpu: string;
    cpuPercent: number;
    memory: string;
    memoryPercent: number;
}

export interface PodMetricItem {
    namespace: string;
    name: string;
    cpu: string;
    cpuMillicores: number;
    memory: string;
    memoryMiB: number;
}

export interface HelmRelease {
    name: string;
    namespace: string;
    revision: string;
    updated: string;
    status: string;
    chart: string;
    app_version?: string;
}

export interface HelmRevision {
    revision: number;
    updated: string;
    status: string;
    chart: string;
    app_version?: string;
    description?: string;
}

export type ClusterIssueSeverity = 'critical' | 'warning';

export interface ClusterIssue {
    id: string;
    kind:
        | 'Pod'
        | 'Node'
        | 'Deployment'
        | 'StatefulSet'
        | 'DaemonSet'
        | 'Job'
        | 'PersistentVolumeClaim';
    resourceType: string;
    name: string;
    namespace?: string;
    severity: ClusterIssueSeverity;
    reason: string;
    message: string;
    restarts?: number;
}

export type TlsCertificateStatus = 'valid' | 'expiring_soon' | 'expired' | 'not_yet_valid';

export interface TlsCertificateInfo {
    index: number;
    subject: string;
    issuer: string;
    subjectAltNames: string[];
    validFrom: string;
    validTo: string;
    daysUntilExpiry: number;
    status: TlsCertificateStatus;
    serialNumber: string;
    fingerprint256: string;
    keyType?: string;
    keySizeBits?: number;
    isCa: boolean;
    isSelfSigned: boolean;
    keyUsage?: string[];
}

export interface SecretCertificateGroup {
    key: string;
    certs: TlsCertificateInfo[];
    error?: string;
}

export interface DockerRegistryEntry {
    registry: string;
    username?: string;
    email?: string;
    hasAuth: boolean;
    hasPassword: boolean;
    password?: string;
}

export interface SecretInspectionResult {
    secretType: string;
    certificates: SecretCertificateGroup[];
    dockerRegistries: DockerRegistryEntry[];
    dockerParseError?: string;
    tlsKeyMatch?: boolean;
    tlsKeyMatchError?: string;
}

export type EnvSourceKind =
    | 'literal'
    | 'configMapKey'
    | 'configMapRef'
    | 'secretKey'
    | 'secretRef'
    | 'fieldRef'
    | 'resourceFieldRef'
    | 'unknown';

export type EnvResolveStatus =
    | 'resolved'
    | 'missing_resource'
    | 'missing_key'
    | 'optional_missing'
    | 'dynamic'
    | 'error';

export interface ResolvedEnvEntry {
    container: string;
    containerType: 'init' | 'container' | 'ephemeral';
    name: string;
    sourceKind: EnvSourceKind;
    sourceRef: string;
    value?: string;
    isSensitive: boolean;
    optional: boolean;
    status: EnvResolveStatus;
    statusDetail?: string;
    isBinary?: boolean;
    byteLength?: number;
}

export type ConnectivityHopStatus = 'pass' | 'warn' | 'fail' | 'info';

export interface ConnectivityHop {
    id: string;
    step: number;
    title: string;
    status: ConnectivityHopStatus;
    summary: string;
    details: string[];
    suggestion?: string;
}

export interface ConnectivityProbeTarget {
    fqdn: string;
    port: number;
    protocol: string;
    label: string;
    sourceNamespace: string;
}

export interface ConnectivityReport {
    targetKind: 'Service' | 'Ingress';
    targetName: string;
    targetNamespace: string;
    sourceNamespace: string;
    overallStatus: ConnectivityHopStatus;
    headline: string;
    hops: ConnectivityHop[];
    probeTargets: ConnectivityProbeTarget[];
    resolvedExternalTarget?: {
        serviceName: string;
        namespace: string;
    };
}

export type DiagnosticSeverity = 'critical' | 'warning' | 'info' | 'healthy';

export interface DiagnosticFinding {
    code: string;
    severity: DiagnosticSeverity;
    title: string;
    summary: string;
    evidence: string[];
    suggestions: string[];
    suggestedCommands?: string[];
}

export interface DiagnosticReport {
    kind: string;
    name: string;
    namespace?: string;
    context?: string;
    generatedAt: string;
    overallSeverity: DiagnosticSeverity;
    headline: string;
    findings: DiagnosticFinding[];
    redactionCount: number;
    chatPrompt: string;
}

export interface RpcRequestMap {
    'kube.getConfig': void;
    'kube.setDefaultContext': { contextName: string };
    'kube.listResources': {
        resourceType: string;
        context?: string;
        namespace?: string;
        fieldSelector?: string;
        labelSelector?: string;
    };
    'kube.getResource': {
        resourceType: string;
        name: string;
        context?: string;
        namespace?: string;
        output?: 'json' | 'yaml';
    };
    'kube.describeResource': {
        resourceType: string;
        name: string;
        context?: string;
        namespace?: string;
    };
    'kube.deleteResource': {
        resourceType: string;
        name: string;
        context?: string;
        namespace?: string;
    };
    'kube.getLogs': {
        resourceType?: string;
        name: string;
        container?: string;
        context?: string;
        namespace?: string;
        previous?: boolean;
        tailLines?: number;
        allContainers?: boolean;
        timestamps?: boolean;
    };
    'kube.getClusterStats': { context: string };
    'kube.getNodeMetrics': { context: string };
    'kube.getPodMetrics': { context: string; namespace?: string };
    'kube.getGraphResources': { context: string; namespace: string };
    'kube.checkArgoCDInstalled': { context: string };
    'kube.getArgoCDNamespace': { context: string };
    'kube.getArgoCDAdminSecret': { context: string; argoNamespace: string };
    'kube.patchResource': {
        resourceType: string;
        name: string;
        namespace?: string;
        context?: string;
        patchType?: 'merge' | 'strategic' | 'json';
        patch: string;
    };
    'kube.annotateResource': {
        resourceType: string;
        name: string;
        namespace?: string;
        context?: string;
        annotations: Record<string, string>;
        overwrite?: boolean;
    };
    'kube.scaleWorkload': {
        resourceType: string;
        name: string;
        replicas: number;
        namespace?: string;
        context?: string;
    };
    'kube.rolloutRestart': {
        resourceType: string;
        name: string;
        namespace?: string;
        context?: string;
    };
    'timeline.getEvents': void;
    'timeline.clear': void;
    'ui.showClusterDetails': { clusterName: string; contextName: string };
    'ui.openResourceEditor': {
        resourceType: string;
        name: string;
        namespace?: string;
        context?: string;
    };
    'ui.openDiff': {
        title: string;
        leftLabel: string;
        rightLabel: string;
        leftContent: string;
        rightContent: string;
    };
    'ui.diagnoseResource': {
        resourceType: string;
        name: string;
        displayKind?: string;
        namespace?: string;
        context?: string;
        openReport?: boolean;
    };
    'ui.handoverToChat': {
        prompt: string;
        resourceLabel?: string;
    };
    'kube.canI': {
        verb: string;
        resource: string;
        namespace?: string;
        context?: string;
    };
    'portForward.start': {
        target: string;
        localPort: number;
        remotePort: number;
        namespace?: string;
        context?: string;
    };
    'portForward.stop': { id: string };
    'portForward.list': void;
    'portForward.openBrowser': { localPort: number };
    'logs.startStream': {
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
    };
    'logs.stopStream': { streamId: string };
    'helm.list': { context?: string; namespace?: string };
    'helm.history': { release: string; namespace: string; context?: string };
    'helm.values': { release: string; namespace: string; context?: string; revision?: number };
    'helm.manifest': { release: string; namespace: string; context?: string; revision?: number };
    'helm.diffRevisions': {
        release: string;
        namespace: string;
        context?: string;
        revA: number;
        revB: number;
    };
    'helm.rollback': { release: string; revision: number; namespace: string; context?: string };
    'secret.inspect': { name: string; namespace?: string; context?: string };
    'pod.inspectEnv': { name: string; namespace?: string; context?: string };
    'connectivity.check': {
        targetKind: 'Service' | 'Ingress';
        name: string;
        namespace?: string;
        context?: string;
        sourceNamespace?: string;
    };
    'terminal.run': { command: string };
}

export interface RpcResponseMap {
    'kube.getConfig': any;
    'kube.setDefaultContext': string;
    'kube.listResources': any;
    'kube.getResource': any;
    'kube.describeResource': string;
    'kube.deleteResource': string;
    'kube.getLogs': string;
    'kube.getClusterStats': any;
    'kube.getNodeMetrics': NodeMetricItem[];
    'kube.getPodMetrics': PodMetricItem[];
    'kube.getGraphResources': Record<string, any>;
    'kube.checkArgoCDInstalled': boolean;
    'kube.getArgoCDNamespace': string;
    'kube.getArgoCDAdminSecret': string;
    'kube.patchResource': string;
    'kube.annotateResource': string;
    'kube.scaleWorkload': string;
    'kube.rolloutRestart': string;
    'timeline.getEvents': any[];
    'timeline.clear': void;
    'ui.showClusterDetails': void;
    'ui.openResourceEditor': void;
    'ui.openDiff': void;
    'ui.diagnoseResource': DiagnosticReport;
    'ui.handoverToChat': { method: 'chat' | 'clipboard' };
    'kube.canI': boolean;
    'portForward.start': PortForwardInfo;
    'portForward.stop': void;
    'portForward.list': PortForwardInfo[];
    'portForward.openBrowser': void;
    'logs.startStream': { streamId: string };
    'logs.stopStream': void;
    'helm.list': HelmRelease[];
    'helm.history': HelmRevision[];
    'helm.values': string;
    'helm.manifest': string;
    'helm.diffRevisions': void;
    'helm.rollback': string;
    'secret.inspect': SecretInspectionResult;
    'pod.inspectEnv': ResolvedEnvEntry[];
    'connectivity.check': ConnectivityReport;
    'terminal.run': void;
}

export type RpcMethod = keyof RpcRequestMap;

export interface RpcRequest<M extends RpcMethod = RpcMethod> {
    kind: 'rpc-request';
    id: string;
    method: M;
    params: RpcRequestMap[M];
}

export interface RpcResponse<M extends RpcMethod = RpcMethod> {
    kind: 'rpc-response';
    id: string;
    ok: boolean;
    data?: RpcResponseMap[M];
    error?: string;
    warnings?: string;
}

export interface PushEventMap {
    themeChanged: number;
    contextsRefreshed: any;
    timelineEventsSnapshot: any[];
    timelineEventNew: any;
    portForwardsChanged: PortForwardInfo[];
    logStreamChunk: { streamId: string; chunk: string };
    logStreamClosed: { streamId: string; code: number | null; error?: string };
}

export type PushEventType = keyof PushEventMap;

export interface PushEvent<E extends PushEventType = PushEventType> {
    kind: 'push-event';
    event: E;
    data: PushEventMap[E];
}

export type WebviewMessage = RpcResponse | PushEvent;

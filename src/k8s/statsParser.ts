import { ClusterIssue, ClusterIssueSeverity } from '../../common/rpcTypes';
import {
    ClusterStats,
    DeployStats,
    NodeStats,
    PodStats,
    ResourceIssue,
    ServiceStats,
} from './kubeClient';

const CRITICAL_WAITING_REASONS = new Set([
    'CrashLoopBackOff',
    'ImagePullBackOff',
    'ErrImagePull',
    'CreateContainerConfigError',
    'CreateContainerError',
    'InvalidImageName',
    'ContainerCannotRun',
]);

const KIND_ORDER: Record<ClusterIssue['kind'], number> = {
    Node: 0,
    Pod: 1,
    Deployment: 2,
    StatefulSet: 3,
    DaemonSet: 4,
    Job: 5,
    PersistentVolumeClaim: 6,
};

function makeIssueId(kind: ClusterIssue['kind'], name: string, namespace?: string): string {
    return `${kind}/${namespace || '_'}/${name}`;
}

export function emptyClusterStats(): ClusterStats {
    return {
        pods: { total: 0, running: 0, failed: 0, pending: 0, data: { failed: [], pending: [] } },
        nodes: { total: 0, ready: 0, notReady: 0 },
        deployments: { total: 0, ready: 0, failed: 0 },
        services: { total: 0 },
        issues: [],
    };
}

function getPodIssue(item: any): {
    bucket: 'running' | 'pending' | 'failed';
    severity?: ClusterIssueSeverity;
    reason: string;
    message: string;
    restarts: number;
} {
    const phase: string = item?.status?.phase || 'Unknown';
    const initStatuses: any[] = Array.isArray(item?.status?.initContainerStatuses)
        ? item.status.initContainerStatuses
        : [];
    const containerStatuses: any[] = Array.isArray(item?.status?.containerStatuses)
        ? item.status.containerStatuses
        : [];
    const allStatuses = [...initStatuses, ...containerStatuses];

    let restarts = 0;
    for (const cs of allStatuses) {
        if (typeof cs?.restartCount === 'number') {
            restarts += cs.restartCount;
        }
    }

    // Check init containers first since they block main containers
    for (const cs of initStatuses) {
        const waiting = cs?.state?.waiting;
        const terminated = cs?.state?.terminated;
        if (waiting?.reason && waiting.reason !== 'PodInitializing') {
            return {
                bucket: 'failed',
                severity: 'critical',
                reason: waiting.reason,
                message: waiting.message || `Init container "${cs.name}" is waiting (${waiting.reason})`,
                restarts,
            };
        }
        if (terminated && typeof terminated.exitCode === 'number' && terminated.exitCode !== 0) {
            return {
                bucket: 'failed',
                severity: 'critical',
                reason: terminated.reason || `ExitCode${terminated.exitCode}`,
                message: terminated.message || `Init container "${cs.name}" exited with code ${terminated.exitCode}`,
                restarts,
            };
        }
    }

    // Check main container waiting / terminated / OOMKilled states
    for (const cs of containerStatuses) {
        const waiting = cs?.state?.waiting;
        const terminated = cs?.state?.terminated;
        const lastTerminated = cs?.lastState?.terminated;

        if (waiting?.reason && CRITICAL_WAITING_REASONS.has(waiting.reason)) {
            return {
                bucket: 'failed',
                severity: 'critical',
                reason: waiting.reason,
                message: waiting.message || `Container "${cs.name}" is in ${waiting.reason}`,
                restarts,
            };
        }
        if (terminated && typeof terminated.exitCode === 'number' && terminated.exitCode !== 0) {
            return {
                bucket: 'failed',
                severity: 'critical',
                reason: terminated.reason || `ExitCode${terminated.exitCode}`,
                message: terminated.message || `Container "${cs.name}" exited with code ${terminated.exitCode}`,
                restarts,
            };
        }
        if (
            cs?.ready === false &&
            (lastTerminated?.reason === 'OOMKilled' || lastTerminated?.exitCode === 137)
        ) {
            return {
                bucket: 'failed',
                severity: 'critical',
                reason: 'OOMKilled',
                message: `Container "${cs.name}" was previously killed for exceeding its memory limit (exit 137)`,
                restarts,
            };
        }
    }

    if (phase === 'Succeeded') {
        return { bucket: 'running', reason: 'Succeeded', message: '', restarts };
    }

    if (phase === 'Running') {
        const unready = containerStatuses.find((cs) => cs?.ready === false);
        if (unready) {
            const waitingReason = unready?.state?.waiting?.reason;
            return {
                bucket: 'pending',
                severity: 'warning',
                reason: waitingReason || 'NotReady',
                message:
                    unready?.state?.waiting?.message ||
                    `Container "${unready?.name || 'container'}" is not Ready`,
                restarts,
            };
        }
        return { bucket: 'running', reason: 'Running', message: '', restarts };
    }

    if (phase === 'Pending') {
        const conditions: any[] = Array.isArray(item?.status?.conditions) ? item.status.conditions : [];
        const unsched = conditions.find((c) => c?.type === 'PodScheduled' && c?.status === 'False');
        if (unsched) {
            return {
                bucket: 'pending',
                severity: 'warning',
                reason: unsched.reason || 'Unschedulable',
                message: unsched.message || 'Pod cannot be scheduled onto any node',
                restarts,
            };
        }
        const waitingContainer = containerStatuses.find((cs) => cs?.state?.waiting?.reason);
        return {
            bucket: 'pending',
            severity: 'warning',
            reason: waitingContainer?.state?.waiting?.reason || item?.status?.reason || 'Pending',
            message:
                waitingContainer?.state?.waiting?.message ||
                item?.status?.message ||
                'Pod is pending startup',
            restarts,
        };
    }

    return {
        bucket: 'failed',
        severity: 'critical',
        reason: item?.status?.reason || phase,
        message: item?.status?.message || `Pod phase is ${phase}`,
        restarts,
    };
}

export function parsePodStats(items: any[]): PodStats {
    let running = 0;
    let failed = 0;
    let pending = 0;
    const failedPods: ResourceIssue[] = [];
    const pendingPods: ResourceIssue[] = [];

    for (const item of items) {
        const status = getPodIssue(item);
        const entry: ResourceIssue = {
            name: item?.metadata?.name || '',
            namespace: item?.metadata?.namespace || '',
            reason: status.reason,
            message: status.message,
        };
        if (status.bucket === 'running') {
            running++;
        } else if (status.bucket === 'pending') {
            pending++;
            pendingPods.push(entry);
        } else {
            failed++;
            failedPods.push(entry);
        }
    }

    return {
        total: items.length,
        running,
        failed,
        pending,
        data: {
            failed: failedPods,
            pending: pendingPods,
        },
    };
}

function extractPodClusterIssues(items: any[]): ClusterIssue[] {
    const issues: ClusterIssue[] = [];
    for (const item of items) {
        const status = getPodIssue(item);
        if (!status.severity) {
            continue;
        }
        const name = item?.metadata?.name || '';
        const namespace = item?.metadata?.namespace || 'default';
        issues.push({
            id: makeIssueId('Pod', name, namespace),
            kind: 'Pod',
            resourceType: 'pod',
            name,
            namespace,
            severity: status.severity,
            reason: status.reason,
            message: status.message,
            restarts: status.restarts > 0 ? status.restarts : undefined,
        });
    }
    return issues;
}

export function parseNodeStats(items: any[]): NodeStats {
    let ready = 0;

    for (const item of items) {
        const conditions = item?.status?.conditions || [];
        const readyCondition = conditions.find((c: any) => c.type === 'Ready');
        if (readyCondition && readyCondition.status === 'True') {
            ready++;
        }
    }

    return {
        total: items.length,
        ready,
        notReady: items.length - ready,
    };
}

function extractNodeClusterIssues(items: any[]): ClusterIssue[] {
    const issues: ClusterIssue[] = [];
    for (const item of items) {
        const name = item?.metadata?.name || '';
        const conditions: any[] = Array.isArray(item?.status?.conditions) ? item.status.conditions : [];
        const readyCond = conditions.find((c) => c?.type === 'Ready');
        if (readyCond && readyCond.status !== 'True') {
            issues.push({
                id: makeIssueId('Node', name),
                kind: 'Node',
                resourceType: 'node',
                name,
                severity: 'critical',
                reason: readyCond.reason || 'NotReady',
                message: readyCond.message || 'Node is not Ready',
            });
            continue;
        }
        for (const pressureType of ['MemoryPressure', 'DiskPressure', 'PIDPressure', 'NetworkUnavailable']) {
            const cond = conditions.find((c) => c?.type === pressureType && c?.status === 'True');
            if (cond) {
                issues.push({
                    id: `${makeIssueId('Node', name)}:${pressureType}`,
                    kind: 'Node',
                    resourceType: 'node',
                    name,
                    severity: 'warning',
                    reason: pressureType,
                    message: cond.message || `Node reports ${pressureType}`,
                });
                break;
            }
        }
    }
    return issues;
}

export function parseDeploymentStats(items: any[]): DeployStats {
    let readyCount = 0;
    let failedCount = 0;

    for (const item of items) {
        const replicas = item?.spec?.replicas ?? 1;
        if (replicas === 0) {
            readyCount++;
            continue;
        }
        const readyReplicas = item?.status?.readyReplicas || 0;
        if (readyReplicas >= replicas) {
            readyCount++;
        } else {
            failedCount++;
        }
    }

    return {
        total: items.length,
        ready: readyCount,
        failed: failedCount,
    };
}

function extractReplicaWorkloadIssues(
    items: any[],
    kind: 'Deployment' | 'StatefulSet',
    resourceType: string
): ClusterIssue[] {
    const issues: ClusterIssue[] = [];
    for (const item of items) {
        const desired = item?.spec?.replicas ?? 1;
        if (desired === 0) {
            continue;
        }
        const ready = item?.status?.readyReplicas || 0;
        const conditions: any[] = Array.isArray(item?.status?.conditions) ? item.status.conditions : [];
        const replicaFailure = conditions.find((c) => c?.type === 'ReplicaFailure' && c?.status === 'True');
        const progressing = conditions.find((c) => c?.type === 'Progressing' && c?.status === 'False');

        if (replicaFailure || progressing || ready < desired) {
            const name = item?.metadata?.name || '';
            const namespace = item?.metadata?.namespace || 'default';
            const severity: ClusterIssueSeverity =
                replicaFailure || progressing || ready === 0 ? 'critical' : 'warning';
            const reason =
                replicaFailure?.reason ||
                progressing?.reason ||
                `${ready}/${desired} Ready`;
            const message =
                replicaFailure?.message ||
                progressing?.message ||
                `${desired - ready} of ${desired} replica(s) not ready`;

            issues.push({
                id: makeIssueId(kind, name, namespace),
                kind,
                resourceType,
                name,
                namespace,
                severity,
                reason,
                message,
            });
        }
    }
    return issues;
}

function extractDaemonSetIssues(items: any[]): ClusterIssue[] {
    const issues: ClusterIssue[] = [];
    for (const item of items) {
        const desired = item?.status?.desiredNumberScheduled || 0;
        const ready = item?.status?.numberReady || 0;
        if (desired > 0 && ready < desired) {
            const name = item?.metadata?.name || '';
            const namespace = item?.metadata?.namespace || 'default';
            issues.push({
                id: makeIssueId('DaemonSet', name, namespace),
                kind: 'DaemonSet',
                resourceType: 'daemonsets',
                name,
                namespace,
                severity: ready === 0 ? 'critical' : 'warning',
                reason: `${ready}/${desired} Ready`,
                message: `${desired - ready} of ${desired} DaemonSet pod(s) not ready`,
            });
        }
    }
    return issues;
}

function extractJobIssues(items: any[]): ClusterIssue[] {
    const issues: ClusterIssue[] = [];
    for (const item of items) {
        const conditions: any[] = Array.isArray(item?.status?.conditions) ? item.status.conditions : [];
        const failedCond = conditions.find((c) => c?.type === 'Failed' && c?.status === 'True');
        const failedCount = typeof item?.status?.failed === 'number' ? item.status.failed : 0;
        if (failedCond || failedCount > 0) {
            const name = item?.metadata?.name || '';
            const namespace = item?.metadata?.namespace || 'default';
            issues.push({
                id: makeIssueId('Job', name, namespace),
                kind: 'Job',
                resourceType: 'jobs',
                name,
                namespace,
                severity: 'critical',
                reason: failedCond?.reason || 'JobFailed',
                message: failedCond?.message || `Job recorded ${failedCount} failed attempt(s)`,
            });
        }
    }
    return issues;
}

function extractPvcIssues(items: any[]): ClusterIssue[] {
    const issues: ClusterIssue[] = [];
    for (const item of items) {
        const phase = item?.status?.phase;
        if (phase === 'Pending' || phase === 'Lost') {
            const name = item?.metadata?.name || '';
            const namespace = item?.metadata?.namespace || 'default';
            issues.push({
                id: makeIssueId('PersistentVolumeClaim', name, namespace),
                kind: 'PersistentVolumeClaim',
                resourceType: 'pvc',
                name,
                namespace,
                severity: phase === 'Lost' ? 'critical' : 'warning',
                reason: phase,
                message:
                    phase === 'Lost'
                        ? 'Bound PersistentVolume was lost'
                        : `Waiting to bind (StorageClass: ${item?.spec?.storageClassName || 'default'})`,
            });
        }
    }
    return issues;
}

export function parseServiceStats(items: any[]): ServiceStats {
    return {
        total: items.length,
    };
}

function sortIssues(issues: ClusterIssue[]): ClusterIssue[] {
    return issues.sort((a, b) => {
        if (a.severity !== b.severity) {
            return a.severity === 'critical' ? -1 : 1;
        }
        const kindDiff = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
        if (kindDiff !== 0) {
            return kindDiff;
        }
        const restartDiff = (b.restarts || 0) - (a.restarts || 0);
        if (restartDiff !== 0) {
            return restartDiff;
        }
        const nsA = a.namespace || '';
        const nsB = b.namespace || '';
        if (nsA !== nsB) {
            return nsA.localeCompare(nsB);
        }
        return a.name.localeCompare(b.name);
    });
}

export function parseClusterStats(items: any[]): ClusterStats {
    const pods: any[] = [];
    const nodes: any[] = [];
    const deployments: any[] = [];
    const statefulSets: any[] = [];
    const daemonSets: any[] = [];
    const jobs: any[] = [];
    const pvcs: any[] = [];
    const services: any[] = [];

    for (const item of items) {
        switch (item?.kind) {
            case 'Pod':
                pods.push(item);
                break;
            case 'Node':
                nodes.push(item);
                break;
            case 'Deployment':
                deployments.push(item);
                break;
            case 'StatefulSet':
                statefulSets.push(item);
                break;
            case 'DaemonSet':
                daemonSets.push(item);
                break;
            case 'Job':
                jobs.push(item);
                break;
            case 'PersistentVolumeClaim':
                pvcs.push(item);
                break;
            case 'Service':
                services.push(item);
                break;
        }
    }

    const issues = sortIssues([
        ...extractNodeClusterIssues(nodes),
        ...extractPodClusterIssues(pods),
        ...extractReplicaWorkloadIssues(deployments, 'Deployment', 'deployment'),
        ...extractReplicaWorkloadIssues(statefulSets, 'StatefulSet', 'statefulsets'),
        ...extractDaemonSetIssues(daemonSets),
        ...extractJobIssues(jobs),
        ...extractPvcIssues(pvcs),
    ]);

    return {
        pods: parsePodStats(pods),
        nodes: parseNodeStats(nodes),
        deployments: parseDeploymentStats(deployments),
        services: parseServiceStats(services),
        issues,
    };
}

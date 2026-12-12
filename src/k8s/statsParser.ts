import {
    ClusterStats,
    DeployStats,
    NodeStats,
    PodStats,
    ResourceIssue,
    ServiceStats,
} from './kubeClient';

export function emptyClusterStats(): ClusterStats {
    return {
        pods: { total: 0, running: 0, failed: 0, pending: 0, data: { failed: [] } },
        nodes: { total: 0, ready: 0, notReady: 0 },
        deployments: { total: 0, ready: 0, failed: 0 },
        services: { total: 0 },
    };
}

export function parsePodStats(items: any[]): PodStats {
    let running = 0;
    let failed = 0;
    let pending = 0;
    const failedPods: ResourceIssue[] = [];

    for (const item of items) {
        const phase = item?.status?.phase;
        if (phase === 'Running' || phase === 'Succeeded') {
            running++;
        } else if (phase === 'Pending') {
            pending++;
        } else {
            failed++;
            failedPods.push({
                name: item?.metadata?.name || '',
                namespace: item?.metadata?.namespace || '',
                reason: item?.status?.reason || '',
                message: item?.status?.message || '',
            });
        }
    }

    return {
        total: items.length,
        running,
        failed,
        pending,
        data: {
            failed: failedPods,
        },
    };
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

export function parseDeploymentStats(items: any[]): DeployStats {
    let readyCount = 0;

    for (const item of items) {
        const readyReplicas = item?.status?.readyReplicas || 0;
        const replicas = item?.spec?.replicas || 0;
        if (readyReplicas === replicas && replicas > 0) {
            readyCount++;
        }
    }

    return {
        total: items.length,
        ready: readyCount,
        failed: items.length - readyCount,
    };
}

export function parseServiceStats(items: any[]): ServiceStats {
    return {
        total: items.length,
    };
}

export function parseClusterStats(items: any[]): ClusterStats {
    const pods: any[] = [];
    const nodes: any[] = [];
    const deployments: any[] = [];
    const services: any[] = [];

    for (const item of items) {
        switch (item?.kind) {
            case 'Pod': {
                pods.push(item);
                break;
            }
            case 'Node': {
                nodes.push(item);
                break;
            }
            case 'Deployment': {
                deployments.push(item);
                break;
            }
            case 'Service': {
                services.push(item);
                break;
            }
        }
    }

    return {
        pods: parsePodStats(pods),
        nodes: parseNodeStats(nodes),
        deployments: parseDeploymentStats(deployments),
        services: parseServiceStats(services),
    };
}

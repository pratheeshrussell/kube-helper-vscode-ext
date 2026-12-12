import { NodeMetricItem, PodMetricItem } from '../../common/rpcTypes';

export function parseCpuMillicores(val: string): number {
    const trimmed = val.trim();
    if (!trimmed || trimmed === '<unknown>') {
        return 0;
    }
    if (trimmed.endsWith('m')) {
        const num = parseFloat(trimmed.slice(0, -1));
        return Number.isFinite(num) ? num : 0;
    }
    if (trimmed.endsWith('n')) {
        const num = parseFloat(trimmed.slice(0, -1));
        return Number.isFinite(num) ? num / 1_000_000 : 0;
    }
    const cores = parseFloat(trimmed);
    return Number.isFinite(cores) ? cores * 1000 : 0;
}

export function parseMemoryMiB(val: string): number {
    const trimmed = val.trim();
    if (!trimmed || trimmed === '<unknown>') {
        return 0;
    }
    const match = /^([0-9]+(?:\.[0-9]+)?)(Ki|Mi|Gi|Ti|K|M|G|T)?$/i.exec(trimmed);
    if (!match) {
        return 0;
    }
    const num = parseFloat(match[1]);
    const unit = (match[2] || '').toLowerCase();
    switch (unit) {
        case 'ki':
            return num / 1024;
        case 'mi':
            return num;
        case 'gi':
            return num * 1024;
        case 'ti':
            return num * 1024 * 1024;
        case 'k':
            return (num * 1000) / (1024 * 1024);
        case 'm':
            return (num * 1_000_000) / (1024 * 1024);
        case 'g':
            return (num * 1_000_000_000) / (1024 * 1024);
        case 't':
            return (num * 1_000_000_000_000) / (1024 * 1024);
        default:
            return num / (1024 * 1024);
    }
}

function parsePercent(val: string): number {
    const cleaned = val.trim().replace('%', '');
    const parsed = parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function parseNodeMetricsOutput(stdout: string): NodeMetricItem[] {
    if (!stdout || !stdout.trim()) {
        return [];
    }
    const items: NodeMetricItem[] = [];
    for (const line of stdout.trim().split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 5) {
            continue;
        }
        items.push({
            name: parts[0],
            cpu: parts[1],
            cpuPercent: parsePercent(parts[2]),
            memory: parts[3],
            memoryPercent: parsePercent(parts[4]),
        });
    }
    return items;
}

export function parsePodMetricsOutput(
    stdout: string,
    hasNamespaceColumn: boolean,
    defaultNamespace = 'default'
): PodMetricItem[] {
    if (!stdout || !stdout.trim()) {
        return [];
    }
    const items: PodMetricItem[] = [];
    for (const line of stdout.trim().split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (hasNamespaceColumn) {
            if (parts.length < 4) {
                continue;
            }
            items.push({
                namespace: parts[0],
                name: parts[1],
                cpu: parts[2],
                cpuMillicores: parseCpuMillicores(parts[2]),
                memory: parts[3],
                memoryMiB: parseMemoryMiB(parts[3]),
            });
        } else {
            if (parts.length < 3) {
                continue;
            }
            items.push({
                namespace: defaultNamespace,
                name: parts[0],
                cpu: parts[1],
                cpuMillicores: parseCpuMillicores(parts[1]),
                memory: parts[2],
                memoryMiB: parseMemoryMiB(parts[2]),
            });
        }
    }
    return items;
}

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
    parseCpuMillicores,
    parseMemoryMiB,
    parseNodeMetricsOutput,
    parsePodMetricsOutput,
} from '../../k8s/metricsParser';

describe('metricsParser', () => {
    it('parses CPU values into millicores', () => {
        assert.equal(parseCpuMillicores('250m'), 250);
        assert.equal(parseCpuMillicores('2'), 2000);
        assert.equal(parseCpuMillicores('500000000n'), 500);
        assert.equal(parseCpuMillicores('<unknown>'), 0);
    });

    it('parses memory values into MiB', () => {
        assert.equal(parseMemoryMiB('512Mi'), 512);
        assert.equal(parseMemoryMiB('2Gi'), 2048);
        assert.equal(parseMemoryMiB('1024Ki'), 1);
        assert.equal(parseMemoryMiB('<unknown>'), 0);
    });

    it('parses kubectl top nodes --no-headers output', () => {
        const raw = [
            'node-a   250m   12%   1024Mi   25%',
            'node-b   1000m  50%   2Gi      50%',
        ].join('\n');
        assert.deepEqual(parseNodeMetricsOutput(raw), [
            { name: 'node-a', cpu: '250m', cpuPercent: 12, memory: '1024Mi', memoryPercent: 25 },
            { name: 'node-b', cpu: '1000m', cpuPercent: 50, memory: '2Gi', memoryPercent: 50 },
        ]);
    });

    it('parses kubectl top pods --no-headers with and without namespace column', () => {
        const allNs = 'kube-system   coredns-1   15m   32Mi\ndefault       api-1     120m  256Mi';
        assert.deepEqual(parsePodMetricsOutput(allNs, true), [
            { namespace: 'kube-system', name: 'coredns-1', cpu: '15m', cpuMillicores: 15, memory: '32Mi', memoryMiB: 32 },
            { namespace: 'default', name: 'api-1', cpu: '120m', cpuMillicores: 120, memory: '256Mi', memoryMiB: 256 },
        ]);

        const singleNs = 'web-1   50m   128Mi';
        assert.deepEqual(parsePodMetricsOutput(singleNs, false, 'prod'), [
            { namespace: 'prod', name: 'web-1', cpu: '50m', cpuMillicores: 50, memory: '128Mi', memoryMiB: 128 },
        ]);
    });
});

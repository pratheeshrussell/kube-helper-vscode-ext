import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
    buildDefaultCopyPodName,
    buildPodDebugCommand,
} from '../../../common/podDebugCommand';

describe('podDebugCommand', () => {
    it('builds an ephemeral container debug command with target, profile, and shell', () => {
        const cmd = buildPodDebugCommand({
            mode: 'ephemeral',
            podName: 'api-7d4b',
            namespace: 'prod',
            context: 'kind-kube-lab-cluster',
            image: 'nicolaka/netshoot:latest',
            targetContainer: 'app',
            profile: 'netadmin',
            command: 'bash',
        });

        assert.equal(
            cmd,
            'kubectl debug -it api-7d4b --image=nicolaka/netshoot:latest --target=app --profile=netadmin -n prod --context kind-kube-lab-cluster -- bash'
        );
    });

    it('builds a copy-image debug command with same-node and share-processes disabled', () => {
        const cmd = buildPodDebugCommand({
            mode: 'copy-image',
            podName: 'api-7d4b',
            namespace: 'staging',
            image: 'busybox:latest',
            copyPodName: 'api-7d4b-dbg',
            sameNode: true,
            shareProcesses: false,
            command: 'sh',
        });

        assert.equal(
            cmd,
            'kubectl debug -it api-7d4b --copy-to=api-7d4b-dbg --image=busybox:latest --share-processes=false --same-node -n staging -- sh'
        );
    });

    it('builds a copy-override debug command for CrashLoopBackOff pods', () => {
        const cmd = buildPodDebugCommand({
            mode: 'copy-override',
            podName: 'test-crashloop',
            namespace: 'kube-helper-test',
            targetContainer: 'app',
            overrideImage: 'alpine:latest',
            sameNode: true,
            command: 'sh',
        });

        assert.equal(
            cmd,
            'kubectl debug -it test-crashloop --copy-to=test-crashloop-debug --container=app --set-image=app=alpine:latest --same-node -n kube-helper-test -- sh'
        );
    });

    it('appends auto-delete cleanup only for copy modes and never for ephemeral mode', () => {
        const copyCmd = buildPodDebugCommand({
            mode: 'copy-override',
            podName: 'test-crashloop',
            namespace: 'kube-helper-test',
            context: 'kind-kube-lab-cluster',
            targetContainer: 'app',
            command: 'sh',
            autoCleanup: true,
        });
        assert.equal(
            copyCmd,
            'kubectl debug -it test-crashloop --copy-to=test-crashloop-debug --container=app -n kube-helper-test --context kind-kube-lab-cluster -- sh; kubectl delete pod test-crashloop-debug -n kube-helper-test --context kind-kube-lab-cluster --ignore-not-found'
        );

        const ephemeralCmd = buildPodDebugCommand({
            mode: 'ephemeral',
            podName: 'live-pod',
            namespace: 'prod',
            image: 'busybox:latest',
            autoCleanup: true,
        });
        assert.ok(!ephemeralCmd.includes('delete pod'));
    });

    it('caps default copy pod names at 63 characters without trailing hyphens', () => {
        const longName = 'a'.repeat(56) + '---extra';
        const copyName = buildDefaultCopyPodName(longName);
        assert.ok(copyName.length <= 63);
        assert.ok(copyName.endsWith('-debug'));
        assert.ok(!copyName.endsWith('--debug'));
    });
});

import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import { TerminableProcess, terminateProcess } from '../../support/processKiller';

class FakeChildProcess extends EventEmitter implements TerminableProcess {
    killed = false;
    exitCode: number | null = null;
    signalCode: NodeJS.Signals | null = null;
    signals: Array<NodeJS.Signals | number | undefined> = [];

    kill(signal?: NodeJS.Signals | number): boolean {
        this.signals.push(signal);
        this.killed = true;
        return true;
    }

    simulateExit(code: number | null, signal: NodeJS.Signals | null = null): void {
        this.exitCode = code;
        this.signalCode = signal;
        this.emit('exit', code, signal);
    }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('terminateProcess', () => {
    it('sends SIGTERM and does not escalate to SIGKILL if process exits within grace period', async () => {
        const proc = new FakeChildProcess();
        let forceKilled = false;

        terminateProcess(proc, {
            graceMs: 40,
            onForceKill: () => {
                forceKilled = true;
            },
        });

        assert.deepEqual(proc.signals, ['SIGTERM']);
        proc.simulateExit(0);

        await delay(70);
        assert.equal(forceKilled, false);
        assert.deepEqual(proc.signals, ['SIGTERM']);
    });

    it('escalates to SIGKILL when process ignores SIGTERM past grace period', async () => {
        const proc = new FakeChildProcess();
        let forceKilled = false;

        terminateProcess(proc, {
            graceMs: 25,
            onForceKill: () => {
                forceKilled = true;
            },
        });

        // Node sets proc.killed = true after SIGTERM even while child is still alive
        assert.equal(proc.killed, true);
        assert.deepEqual(proc.signals, ['SIGTERM']);

        await delay(60);
        assert.equal(forceKilled, true);
        assert.deepEqual(proc.signals, ['SIGTERM', 'SIGKILL']);
    });

    it('does nothing when the process has already exited', async () => {
        const proc = new FakeChildProcess();
        proc.exitCode = 0;

        terminateProcess(proc, { graceMs: 20 });
        await delay(40);
        assert.deepEqual(proc.signals, []);
    });

    it('supports cancelling the pending SIGKILL escalation timer', async () => {
        const proc = new FakeChildProcess();
        let forceKilled = false;

        const handle = terminateProcess(proc, {
            graceMs: 30,
            onForceKill: () => {
                forceKilled = true;
            },
        });
        handle.cancel();

        await delay(60);
        assert.equal(forceKilled, false);
        assert.deepEqual(proc.signals, ['SIGTERM']);
    });
});

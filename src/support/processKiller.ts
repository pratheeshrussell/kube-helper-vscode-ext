export interface TerminableProcess {
    readonly killed: boolean;
    readonly exitCode: number | null;
    readonly signalCode: NodeJS.Signals | null;
    kill(signal?: NodeJS.Signals | number): boolean;
    once(event: 'exit' | 'close', listener: (...args: any[]) => void): this;
    removeListener?(event: 'exit' | 'close', listener: (...args: any[]) => void): this;
}

export interface TerminateProcessOptions {
    /** Grace period before escalating from SIGTERM to SIGKILL (default: 2000ms). */
    graceMs?: number;
    /** Optional callback invoked right before SIGKILL is sent. */
    onForceKill?: () => void;
}

export interface TerminationHandle {
    /** Cancels any pending SIGKILL escalation timer without sending another signal. */
    cancel: () => void;
}

export const DEFAULT_FORCE_KILL_GRACE_MS = 2000;

/**
 * Gracefully terminates a child process with SIGTERM, escalating to SIGKILL if it
 * has not exited within `graceMs`. Safe to call on already-exited processes.
 */
export function terminateProcess(
    proc: TerminableProcess,
    options: TerminateProcessOptions = {}
): TerminationHandle {
    const graceMs = options.graceMs ?? DEFAULT_FORCE_KILL_GRACE_MS;

    if (proc.exitCode !== null || proc.signalCode !== null) {
        return { cancel: () => undefined };
    }

    if (!proc.killed) {
        try {
            proc.kill('SIGTERM');
        } catch {
            // Process may have exited between check and signal
        }
    }

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
        if (settled) {
            return;
        }
        settled = true;
        if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
        }
        if (proc.removeListener) {
            proc.removeListener('exit', cleanup);
            proc.removeListener('close', cleanup);
        }
    };

    proc.once('exit', cleanup);
    proc.once('close', cleanup);

    timer = setTimeout(() => {
        if (settled) {
            return;
        }
        timer = undefined;
        if (proc.exitCode === null && proc.signalCode === null) {
            options.onForceKill?.();
            try {
                proc.kill('SIGKILL');
            } catch {
                // Ignore if process exited concurrently
            }
        }
        cleanup();
    }, graceMs);

    if (typeof (timer as NodeJS.Timeout).unref === 'function') {
        (timer as NodeJS.Timeout).unref();
    }

    return { cancel: cleanup };
}

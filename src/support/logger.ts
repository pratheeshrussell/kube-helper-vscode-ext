import * as vscode from 'vscode';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

const CHANNEL_NAME = 'Kube Helper';

let channel: vscode.OutputChannel | undefined;

function getChannel(): vscode.OutputChannel {
    if (!channel) {
        channel = vscode.window.createOutputChannel(CHANNEL_NAME);
    }
    return channel;
}

function formatError(err: unknown): string {
    if (err instanceof Error) {
        return err.stack || err.message;
    }
    if (typeof err === 'string') {
        return err;
    }
    try {
        return JSON.stringify(err);
    } catch {
        return String(err);
    }
}

function write(level: LogLevel, scope: string, message: string, err?: unknown): void {
    const timestamp = new Date().toISOString();
    const cleanedMessage = message.trimEnd();
    let line = `[${timestamp}] [${level}] [${scope}] ${cleanedMessage}`;
    if (err !== undefined) {
        line += ` — ${formatError(err).trimEnd()}`;
    }
    getChannel().appendLine(line);
}

/**
 * Ensures the shared OutputChannel is created and returns a Disposable for context.subscriptions.
 */
export function initLogger(): vscode.Disposable {
    getChannel();
    return {
        dispose: () => {
            logger.dispose();
        },
    };
}

export const logger = {
    info(scope: string, message: string): void {
        write('INFO', scope, message);
    },

    warn(scope: string, message: string, err?: unknown): void {
        write('WARN', scope, message, err);
    },

    error(scope: string, message: string, err?: unknown): void {
        write('ERROR', scope, message, err);
    },

    show(preserveFocus = true): void {
        getChannel().show(preserveFocus);
    },

    dispose(): void {
        if (channel) {
            channel.dispose();
            channel = undefined;
        }
    },
};

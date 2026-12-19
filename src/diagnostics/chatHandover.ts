import * as vscode from 'vscode';

export interface ChatHandoverResult {
    method: 'chat' | 'clipboard';
}

const CHAT_OPEN_COMMAND = 'workbench.action.chat.open';

/**
 * Copies a redacted diagnostic prompt to the clipboard and, when the host
 * editor exposes VS Code's built-in chat command, opens Chat prefilled with it.
 * Falls back cleanly to clipboard-only handover in Cursor, Antigravity, or
 * environments without Chat installed.
 */
export async function handoverPromptToChat(
    prompt: string,
    resourceLabel?: string
): Promise<ChatHandoverResult> {
    await vscode.env.clipboard.writeText(prompt);

    const target = resourceLabel ? ` for ${resourceLabel}` : '';
    try {
        const commands = await vscode.commands.getCommands(true);
        if (commands.includes(CHAT_OPEN_COMMAND)) {
            await vscode.commands.executeCommand(CHAT_OPEN_COMMAND, { query: prompt });
            vscode.window.showInformationMessage(
                `Opened diagnostic prompt${target} in Chat (also copied to clipboard).`
            );
            return { method: 'chat' };
        }
    } catch {
        // Host may register chat command with a different signature or disable it;
        // clipboard copy above already succeeded.
    }

    vscode.window.showInformationMessage(
        `Redacted diagnostic prompt${target} copied — paste it into Chat.`
    );
    return { method: 'clipboard' };
}

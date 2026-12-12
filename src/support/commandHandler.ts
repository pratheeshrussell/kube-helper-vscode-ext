import * as vscode from 'vscode';

export const runCommandTerminal = async (command: string) => {
    try {
        const terminal = vscode.window.createTerminal({
            env: {
                "KUBE_EDITOR": "code --wait --new-window --reuse-window"
            },
            isTransient: false
        });
        terminal.show();
        terminal.sendText(command, true);
    } catch (error) {
        vscode.window.showErrorMessage(`Failed to execute command: ${error}`);
    }
};
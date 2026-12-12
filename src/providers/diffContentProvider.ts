import { randomUUID } from 'crypto';
import * as vscode from 'vscode';

export const KUBE_DIFF_SCHEME = 'kube-helper-diff';

export interface OpenDiffParams {
    title: string;
    leftLabel: string;
    rightLabel: string;
    leftContent: string;
    rightContent: string;
    extension?: string;
}

export class DiffContentProvider implements vscode.TextDocumentContentProvider {
    private contents = new Map<string, string>();
    private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri>();
    readonly onDidChange = this._onDidChange.event;

    provideTextDocumentContent(uri: vscode.Uri): string {
        return this.contents.get(uri.toString()) ?? '';
    }

    async openDiff(params: OpenDiffParams): Promise<void> {
        const diffId = randomUUID();
        const ext = params.extension || 'yaml';
        const leftUri = vscode.Uri.from({
            scheme: KUBE_DIFF_SCHEME,
            path: `/${diffId}/${encodeURIComponent(params.leftLabel)}.${ext}`,
        });
        const rightUri = vscode.Uri.from({
            scheme: KUBE_DIFF_SCHEME,
            path: `/${diffId}/${encodeURIComponent(params.rightLabel)}.${ext}`,
        });

        this.contents.set(leftUri.toString(), params.leftContent);
        this.contents.set(rightUri.toString(), params.rightContent);
        this._onDidChange.fire(leftUri);
        this._onDidChange.fire(rightUri);

        await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, params.title);
    }

    dispose(): void {
        this.contents.clear();
        this._onDidChange.dispose();
    }
}

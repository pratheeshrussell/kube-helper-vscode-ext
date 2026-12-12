import * as vscode from 'vscode';
import { Utils } from '../support/utils';

export interface WebviewHtmlOptions {
    webview: vscode.Webview;
    extensionUri: vscode.Uri;
    bodyClass: string;
    page: string;
    dataAttributes?: Record<string, string>;
}

function escapeHtmlAttr(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

export function buildWebviewHtml(options: WebviewHtmlOptions): string {
    const { webview, extensionUri, bodyClass, page, dataAttributes } = options;
    const themeKind: vscode.ColorThemeKind = vscode.window.activeColorTheme.kind;

    const styleResetUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'assets', 'css', 'reset.css')
    );
    const styleBootstrapUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'assets', 'css', 'bootstrap-grid.min.css')
    );
    const styleVSCodeUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'assets', 'css', 'vscode.css')
    );
    const stylePrimeIconUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'assets', 'css', 'primeicons.css')
    );
    const scriptUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'dist', 'view', 'view.bundle.js')
    );
    const styleMainUri = webview.asWebviewUri(
        vscode.Uri.joinPath(extensionUri, 'dist', 'view', 'view.css')
    );

    const nonce = Utils.getNonce();

    const extraAttrs = dataAttributes
        ? Object.entries(dataAttributes)
              .map(([key, val]) => `data-${escapeHtmlAttr(key)}="${escapeHtmlAttr(val)}"`)
              .join(' ')
        : '';

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="img-src https: data:; style-src 'unsafe-inline' ${webview.cspSource}; script-src 'nonce-${nonce}';">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link href="${styleResetUri}" rel="stylesheet">
    <link href="${styleBootstrapUri}" rel="stylesheet">
    <link href="${stylePrimeIconUri}" rel="stylesheet">
    <link href="${styleVSCodeUri}" rel="stylesheet">
    <link href="${styleMainUri}" rel="stylesheet">
    <script nonce="${nonce}">
        const tsvscode = acquireVsCodeApi();
    </script>
</head>
<body class="${escapeHtmlAttr(bodyClass)}" data-page="${escapeHtmlAttr(page)}" data-theme="${themeKind}" ${extraAttrs}>
    <div id="kube-helper-app"></div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

import * as vscode from 'vscode';
import CreateClusterDetailsPanelUI from './clusterDetailsPanel';
import { KubeClient } from '../k8s/kubeClient';
import { defaultKubeClient } from '../k8s/kubectlClient';
import { handleRpcMessage, postPushEvent } from '../rpc/rpcHandler';
import { buildWebviewHtml } from './webviewHtml';
import { PortForwardManager } from '../support/portForwardManager';
import { LogStreamManager } from '../support/logStreamManager';
import { DiffContentProvider } from '../providers/diffContentProvider';

export class SidebarUIProvider implements vscode.WebviewViewProvider {
    _view?: vscode.WebviewView;
    _doc?: vscode.TextDocument;
    private _disposables: vscode.Disposable[] = [];

    constructor(
        private readonly _extensionUri: vscode.Uri,
        private readonly _kubeClient: KubeClient = defaultKubeClient,
        private readonly _portForwardManager?: PortForwardManager,
        private readonly _logStreamManager?: LogStreamManager,
        private readonly _diffProvider?: DiffContentProvider
    ) {}

    public resolveWebviewView(webviewView: vscode.WebviewView) {
        this._disposeListeners();
        this._view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri],
        };

        webviewView.webview.html = buildWebviewHtml({
            webview: webviewView.webview,
            extensionUri: this._extensionUri,
            bodyClass: 'sidebar',
            page: 'sidebar',
        });

        this._disposables.push(
            webviewView.webview.onDidReceiveMessage(async (data) => {
                await handleRpcMessage(webviewView.webview, data, {
                    kubeClient: this._kubeClient,
                    portForwardManager: this._portForwardManager,
                    onShowClusterDetails: ({ clusterName, contextName }) => {
                        if (clusterName) {
                            const clusterDetailsPanel = new CreateClusterDetailsPanelUI(
                                this._extensionUri,
                                { clusterName, contextName },
                                this._kubeClient,
                                this._portForwardManager,
                                this._logStreamManager,
                                this._diffProvider
                            );
                            clusterDetailsPanel.show(`Cluster ${clusterName}`);
                        }
                    },
                });
            }),
            vscode.window.onDidChangeActiveColorTheme((theme) => {
                postPushEvent(webviewView.webview, 'themeChanged', theme.kind);
            }),
            webviewView.onDidDispose(() => {
                this._disposeListeners();
                if (this._view === webviewView) {
                    this._view = undefined;
                }
            })
        );

        if (this._portForwardManager) {
            this._disposables.push(
                this._portForwardManager.onDidChange((forwards) => {
                    postPushEvent(webviewView.webview, 'portForwardsChanged', forwards);
                })
            );
        }
    }

    public revive(panel: vscode.WebviewView) {
        this._view = panel;
    }

    private _disposeListeners() {
        while (this._disposables.length > 0) {
            this._disposables.pop()?.dispose();
        }
    }
}

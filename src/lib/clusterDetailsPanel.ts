import * as vscode from 'vscode';
import { EventWatcher } from '../support/eventWatcher';
import { KubeClient } from '../k8s/kubeClient';
import { defaultKubeClient } from '../k8s/kubectlClient';
import { handleRpcMessage, postPushEvent } from '../rpc/rpcHandler';
import { buildWebviewHtml } from './webviewHtml';
import { PortForwardManager } from '../support/portForwardManager';
import { LogStreamManager } from '../support/logStreamManager';
import { DiffContentProvider } from '../providers/diffContentProvider';

export default class CreateClusterDetailsPanelUI {
    private static activePanels = new Map<string, vscode.WebviewPanel>();

    constructor(
        private readonly _extensionUri: vscode.Uri,
        private readonly _params: {
            clusterName: string;
            contextName: string;
        },
        private readonly _kubeClient: KubeClient = defaultKubeClient,
        private readonly _portForwardManager?: PortForwardManager,
        private readonly _logStreamManager?: LogStreamManager,
        private readonly _diffProvider?: DiffContentProvider
    ) {}

    show(title = 'Cluster Details') {
        const existingPanel = CreateClusterDetailsPanelUI.activePanels.get(this._params.contextName);
        if (existingPanel) {
            existingPanel.reveal(vscode.ViewColumn.One);
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            'KubeHelperClusterDetailsWindow',
            `Cluster ${this._params.clusterName}`,
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                enableForms: true,
                retainContextWhenHidden: true,
            }
        );

        panel.title = title;
        panel.iconPath = {
            light: vscode.Uri.joinPath(this._extensionUri, 'assets/images/kube-helper.png'),
            dark: vscode.Uri.joinPath(this._extensionUri, 'assets/images/kube-helper.png'),
        };

        CreateClusterDetailsPanelUI.activePanels.set(this._params.contextName, panel);

        const disposables: vscode.Disposable[] = [];
        const eventWatcher = EventWatcher.getInstance(this._params.contextName);
        eventWatcher.subscribe(panel);

        disposables.push(
            panel.webview.onDidReceiveMessage(async (data) => {
                await handleRpcMessage(panel.webview, data, {
                    kubeClient: this._kubeClient,
                    eventWatcher,
                    portForwardManager: this._portForwardManager,
                    logStreamManager: this._logStreamManager,
                    diffProvider: this._diffProvider,
                });
            }),
            vscode.window.onDidChangeActiveColorTheme((theme) => {
                postPushEvent(panel.webview, 'themeChanged', theme.kind);
            })
        );

        panel.onDidDispose(() => {
            CreateClusterDetailsPanelUI.activePanels.delete(this._params.contextName);
            this._logStreamManager?.stopForWebview(panel.webview);
            while (disposables.length > 0) {
                disposables.pop()?.dispose();
            }
        });

        const configuredDefaultTab = vscode.workspace
            .getConfiguration('kubeHelper')
            .get<string>('cluster.defaultTab', 'dashboard');
        const defaultTab = configuredDefaultTab === 'namespaces' ? 'ns' : 'dashboard';

        panel.webview.html = buildWebviewHtml({
            webview: panel.webview,
            extensionUri: this._extensionUri,
            bodyClass: 'cluster-details',
            page: 'clusteroverview',
            dataAttributes: {
                'cluster-name': this._params.clusterName,
                'context-name': this._params.contextName,
                'default-tab': defaultTab,
            },
        });
    }
}

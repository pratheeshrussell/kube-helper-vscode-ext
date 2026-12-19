import * as vscode from 'vscode';
import { SidebarUIProvider } from './lib/sidebar';
import { KubeClient } from './k8s/kubeClient';
import { KubectlClient } from './k8s/kubectlClient';
import { postPushEvent } from './rpc/rpcHandler';
import { EventWatcher } from './support/eventWatcher';
import {
	KUBE_ORIGINAL_SCHEME,
	KUBE_RESOURCE_SCHEME,
	KubeOriginalContentProvider,
	KubeResourceFileSystemProvider,
} from './providers/kubeResourceFsProvider';
import { PortForwardManager, showPortForwardQuickPick } from './support/portForwardManager';
import { ContextStatusBar } from './support/contextStatusBar';
import { LogStreamManager } from './support/logStreamManager';
import { DiffContentProvider, KUBE_DIFF_SCHEME } from './providers/diffContentProvider';
import { initLogger, logger } from './support/logger';

let portForwardManager: PortForwardManager | undefined;
let logStreamManager: LogStreamManager | undefined;

export function activate(context: vscode.ExtensionContext) {
	const loggerDisposable = initLogger();
	logger.info('Extension', 'Kube Helper activated');
	const kubeClient: KubeClient = new KubectlClient();
	portForwardManager = new PortForwardManager();
	logStreamManager = new LogStreamManager();
	const diffProvider = new DiffContentProvider();
	const sideBarProvider = new SidebarUIProvider(
		context.extensionUri,
		kubeClient,
		portForwardManager,
		logStreamManager,
		diffProvider
	);

	const pushSidebarRefresh = async () => {
		if (sideBarProvider._view) {
			const res = await kubeClient.getConfig();
			postPushEvent(
				sideBarProvider._view.webview,
				'contextsRefreshed',
				res.ok ? res.data : { error: res.error || 'Failed to load kubeconfig' }
			);
		}
	};

	const contextStatusBar = new ContextStatusBar(kubeClient, pushSidebarRefresh);
	void contextStatusBar.refresh();

	const refreshCmd = vscode.commands.registerCommand('kube-helper.context-refresh', async () => {
		await contextStatusBar.refresh();
		await pushSidebarRefresh();
	});

	const switchContextCmd = vscode.commands.registerCommand('kube-helper.switch-context', async () => {
		await contextStatusBar.switchContext();
	});

	const switchNamespaceCmd = vscode.commands.registerCommand('kube-helper.switch-namespace', async () => {
		await contextStatusBar.switchNamespace();
	});

	const managePortForwardsCmd = vscode.commands.registerCommand('kube-helper.manage-port-forwards', async () => {
		if (portForwardManager) {
			await showPortForwardQuickPick(portForwardManager);
		}
	});

	const originalProvider = new KubeOriginalContentProvider();
	const fsProvider = new KubeResourceFileSystemProvider(kubeClient, originalProvider);

	context.subscriptions.push(
		loggerDisposable,
		portForwardManager,
		logStreamManager,
		diffProvider,
		contextStatusBar,
		refreshCmd,
		switchContextCmd,
		switchNamespaceCmd,
		managePortForwardsCmd,
		vscode.workspace.registerTextDocumentContentProvider(KUBE_ORIGINAL_SCHEME, originalProvider),
		vscode.workspace.registerTextDocumentContentProvider(KUBE_DIFF_SCHEME, diffProvider),
		vscode.workspace.registerFileSystemProvider(KUBE_RESOURCE_SCHEME, fsProvider, {
			isCaseSensitive: true,
		}),
		vscode.window.registerWebviewViewProvider(
			'kube-helper-sidebar',
			sideBarProvider
		)
	);
}

// This method is called when your extension is deactivated
export function deactivate() {
	logger.info('Extension', 'Kube Helper deactivating');
	EventWatcher.disposeAll();
	portForwardManager?.stopAll();
	logStreamManager?.disposeAll();
	logger.dispose();
}

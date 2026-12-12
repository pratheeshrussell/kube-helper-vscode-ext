import * as vscode from 'vscode';
import { KubeClient } from '../k8s/kubeClient';

export class ContextStatusBar implements vscode.Disposable {
    private statusBarItem: vscode.StatusBarItem;
    private currentContext: string | undefined;

    constructor(
        private readonly kubeClient: KubeClient,
        private readonly onContextsChanged?: () => Promise<void> | void
    ) {
        this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
        this.statusBarItem.command = 'kube-helper.switch-context';
        this.statusBarItem.tooltip = 'Click to switch Kubernetes context';
        this.statusBarItem.text = '$(cloud) Kube: ...';
        this.statusBarItem.show();
    }

    async refresh(): Promise<void> {
        const res = await this.kubeClient.getConfig();
        if (res.ok && res.data) {
            const current = res.data['current-context'];
            this.currentContext = typeof current === 'string' && current.length > 0 ? current : undefined;
            this.statusBarItem.text = this.currentContext
                ? `$(cloud) ${this.currentContext}`
                : '$(cloud) No Kube Context';
        } else {
            this.currentContext = undefined;
            this.statusBarItem.text = '$(cloud) Kube Unavailable';
        }
    }

    async switchContext(): Promise<void> {
        const res = await this.kubeClient.getConfig();
        if (!res.ok || !res.data) {
            vscode.window.showErrorMessage(`Failed to read kubeconfig: ${res.error || 'Unknown error'}`);
            return;
        }

        const current = res.data['current-context'];
        const contexts: any[] = res.data.contexts || [];
        if (contexts.length === 0) {
            vscode.window.showInformationMessage('No Kubernetes contexts found in kubeconfig.');
            return;
        }

        const items: Array<vscode.QuickPickItem & { contextName: string }> = contexts.map((ctx) => ({
            label: `${ctx.name === current ? '$(star-full) ' : ''}${ctx.name}`,
            description: ctx.context?.cluster || '',
            detail: ctx.context?.namespace ? `Namespace: ${ctx.context.namespace}` : undefined,
            contextName: ctx.name,
        }));

        const picked = await vscode.window.showQuickPick(items, {
            placeHolder: 'Select a Kubernetes context to set as active',
        });

        if (!picked) {
            return;
        }

        const setRes = await this.kubeClient.setDefaultContext(picked.contextName);
        if (!setRes.ok) {
            vscode.window.showErrorMessage(`Failed to switch context: ${setRes.error}`);
            return;
        }

        await this.refresh();
        if (this.onContextsChanged) {
            await this.onContextsChanged();
        }
        vscode.window.showInformationMessage(`Switched Kubernetes context to ${picked.contextName}`);
    }

    async switchNamespace(): Promise<void> {
        if (!this.currentContext) {
            await this.refresh();
        }
        const res = await this.kubeClient.listResources<{ items?: Array<{ metadata?: { name?: string } }> }>({
            resourceType: 'namespaces',
            context: this.currentContext,
        });

        if (!res.ok || !res.data) {
            vscode.window.showErrorMessage(`Failed to list namespaces: ${res.error || 'Unknown error'}`);
            return;
        }

        const names = (res.data.items || [])
            .map((item) => item.metadata?.name)
            .filter((name): name is string => Boolean(name));

        if (names.length === 0) {
            vscode.window.showInformationMessage('No namespaces found.');
            return;
        }

        const picked = await vscode.window.showQuickPick(names, {
            placeHolder: 'Select default namespace for current context',
        });

        if (!picked) {
            return;
        }

        const setRes = await this.kubeClient.setDefaultNamespace(picked);
        if (!setRes.ok) {
            vscode.window.showErrorMessage(`Failed to set namespace: ${setRes.error}`);
            return;
        }

        if (this.onContextsChanged) {
            await this.onContextsChanged();
        }
        vscode.window.showInformationMessage(`Set default namespace to ${picked}`);
    }

    dispose(): void {
        this.statusBarItem.dispose();
    }
}

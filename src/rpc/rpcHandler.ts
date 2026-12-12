import * as vscode from 'vscode';
import {
    PushEvent,
    PushEventMap,
    PushEventType,
    RpcMethod,
    RpcRequest,
    RpcRequestMap,
    RpcResponse,
} from '../../common/rpcTypes';
import { KubeClient, KubeResult } from '../k8s/kubeClient';
import { EventWatcher } from '../support/eventWatcher';
import { runCommandTerminal } from '../support/commandHandler';
import { buildKubeResourceUri } from '../providers/kubeResourceFsProvider';
import { PortForwardManager } from '../support/portForwardManager';
import { LogStreamManager } from '../support/logStreamManager';
import { DiffContentProvider } from '../providers/diffContentProvider';
import { defaultHelmService, HelmService } from '../support/helmService';

export interface RpcHandlerDeps {
    kubeClient: KubeClient;
    eventWatcher?: EventWatcher;
    portForwardManager?: PortForwardManager;
    logStreamManager?: LogStreamManager;
    diffProvider?: DiffContentProvider;
    helmService?: HelmService;
    onShowClusterDetails?: (params: { clusterName: string; contextName: string }) => void;
}

export function postPushEvent<E extends PushEventType>(
    webview: vscode.Webview,
    event: E,
    data: PushEventMap[E]
): void {
    const payload: PushEvent<E> = {
        kind: 'push-event',
        event,
        data,
    };
    webview.postMessage(payload);
}

function sendResult<T>(
    webview: vscode.Webview,
    id: string,
    result: KubeResult<T>
): void {
    const response: RpcResponse = {
        kind: 'rpc-response',
        id,
        ok: result.ok,
        data: result.data,
        error: result.error,
        warnings: result.warnings,
    };
    webview.postMessage(response);
}

function sendSuccess(webview: vscode.Webview, id: string, data?: unknown): void {
    const response: RpcResponse = {
        kind: 'rpc-response',
        id,
        ok: true,
        data,
    };
    webview.postMessage(response);
}

function sendError(webview: vscode.Webview, id: string, error: string): void {
    const response: RpcResponse = {
        kind: 'rpc-response',
        id,
        ok: false,
        error,
    };
    webview.postMessage(response);
}

function isRpcRequest(message: unknown): message is RpcRequest {
    return (
        typeof message === 'object' &&
        message !== null &&
        (message as RpcRequest).kind === 'rpc-request' &&
        typeof (message as RpcRequest).id === 'string' &&
        typeof (message as RpcRequest).method === 'string'
    );
}

export async function handleRpcMessage(
    webview: vscode.Webview,
    message: unknown,
    deps: RpcHandlerDeps
): Promise<void> {
    if (!isRpcRequest(message)) {
        return;
    }

    const { id, method, params } = message;

    try {
        switch (method as RpcMethod) {
            case 'kube.getConfig': {
                sendResult(webview, id, await deps.kubeClient.getConfig());
                break;
            }
            case 'kube.setDefaultContext': {
                const p = params as RpcRequestMap['kube.setDefaultContext'];
                sendResult(webview, id, await deps.kubeClient.setDefaultContext(p.contextName));
                break;
            }
            case 'kube.listResources': {
                const p = params as RpcRequestMap['kube.listResources'];
                sendResult(webview, id, await deps.kubeClient.listResources(p));
                break;
            }
            case 'kube.getResource': {
                const p = params as RpcRequestMap['kube.getResource'];
                sendResult(webview, id, await deps.kubeClient.getResource(p));
                break;
            }
            case 'kube.describeResource': {
                const p = params as RpcRequestMap['kube.describeResource'];
                sendResult(webview, id, await deps.kubeClient.describeResource(p));
                break;
            }
            case 'kube.deleteResource': {
                const p = params as RpcRequestMap['kube.deleteResource'];
                sendResult(webview, id, await deps.kubeClient.deleteResource(p));
                break;
            }
            case 'kube.getLogs': {
                const p = params as RpcRequestMap['kube.getLogs'];
                sendResult(webview, id, await deps.kubeClient.getLogs(p));
                break;
            }
            case 'kube.getClusterStats': {
                const p = params as RpcRequestMap['kube.getClusterStats'];
                const stats = await deps.kubeClient.getClusterStats(p.context);
                sendSuccess(webview, id, stats);
                break;
            }
            case 'kube.getNodeMetrics': {
                const p = params as RpcRequestMap['kube.getNodeMetrics'];
                sendResult(webview, id, await deps.kubeClient.getNodeMetrics(p.context));
                break;
            }
            case 'kube.getPodMetrics': {
                const p = params as RpcRequestMap['kube.getPodMetrics'];
                sendResult(webview, id, await deps.kubeClient.getPodMetrics(p));
                break;
            }
            case 'kube.getGraphResources': {
                const p = params as RpcRequestMap['kube.getGraphResources'];
                const resources = await deps.kubeClient.getGraphResources(p);
                sendSuccess(webview, id, resources);
                break;
            }
            case 'kube.checkArgoCDInstalled': {
                const p = params as RpcRequestMap['kube.checkArgoCDInstalled'];
                const present = await deps.kubeClient.checkArgoCDInstalled(p.context);
                sendSuccess(webview, id, present);
                break;
            }
            case 'kube.getArgoCDNamespace': {
                const p = params as RpcRequestMap['kube.getArgoCDNamespace'];
                const ns = await deps.kubeClient.getArgoCDNamespace(p.context);
                sendSuccess(webview, id, ns);
                break;
            }
            case 'kube.getArgoCDAdminSecret': {
                const p = params as RpcRequestMap['kube.getArgoCDAdminSecret'];
                sendResult(webview, id, await deps.kubeClient.getArgoCDAdminSecret(p));
                break;
            }
            case 'kube.patchResource': {
                const p = params as RpcRequestMap['kube.patchResource'];
                sendResult(webview, id, await deps.kubeClient.patchResource(p));
                break;
            }
            case 'kube.annotateResource': {
                const p = params as RpcRequestMap['kube.annotateResource'];
                sendResult(webview, id, await deps.kubeClient.annotateResource(p));
                break;
            }
            case 'kube.scaleWorkload': {
                const p = params as RpcRequestMap['kube.scaleWorkload'];
                sendResult(webview, id, await deps.kubeClient.scaleWorkload(p));
                break;
            }
            case 'kube.rolloutRestart': {
                const p = params as RpcRequestMap['kube.rolloutRestart'];
                sendResult(webview, id, await deps.kubeClient.rolloutRestart(p));
                break;
            }
            case 'timeline.getEvents': {
                const events = deps.eventWatcher ? deps.eventWatcher.getEvents() : [];
                sendSuccess(webview, id, events);
                break;
            }
            case 'timeline.clear': {
                if (deps.eventWatcher) {
                    deps.eventWatcher.clearEvents();
                }
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'ui.showClusterDetails': {
                const p = params as RpcRequestMap['ui.showClusterDetails'];
                if (deps.onShowClusterDetails) {
                    deps.onShowClusterDetails(p);
                }
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'ui.openResourceEditor': {
                const p = params as RpcRequestMap['ui.openResourceEditor'];
                const uri = buildKubeResourceUri({
                    context: p.context,
                    namespace: p.namespace,
                    resourceType: p.resourceType,
                    name: p.name,
                });
                const doc = await vscode.workspace.openTextDocument(uri);
                await vscode.window.showTextDocument(doc, { preview: false });
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'ui.openDiff': {
                if (!deps.diffProvider) {
                    sendError(webview, id, 'DiffContentProvider is not configured');
                    break;
                }
                const p = params as RpcRequestMap['ui.openDiff'];
                await deps.diffProvider.openDiff(p);
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'kube.canI': {
                const p = params as RpcRequestMap['kube.canI'];
                const allowed = await deps.kubeClient.canI(p);
                sendSuccess(webview, id, allowed);
                break;
            }
            case 'ui.diagnoseResource': {
                const p = params as RpcRequestMap['ui.diagnoseResource'];
                const lowerType = p.resourceType.toLowerCase();
                const eventKind = p.displayKind || p.resourceType;
                const supportsLogs = [
                    'pod',
                    'pods',
                    'deployment',
                    'deployments',
                    'statefulset',
                    'statefulsets',
                    'daemonset',
                    'daemonsets',
                    'job',
                    'jobs',
                    'replicaset',
                    'replicasets',
                ].includes(lowerType);
                const isPod = lowerType === 'pod' || lowerType === 'pods';

                const [describeRes, eventsRes, logsRes, prevLogsRes] = await Promise.all([
                    deps.kubeClient.describeResource({
                        resourceType: p.resourceType,
                        name: p.name,
                        namespace: p.namespace,
                        context: p.context,
                    }),
                    deps.kubeClient.listResources<{ items?: any[] }>({
                        resourceType: 'events',
                        namespace: p.namespace,
                        context: p.context,
                        fieldSelector: `involvedObject.kind=${eventKind},involvedObject.name=${p.name}`,
                    }),
                    supportsLogs
                        ? deps.kubeClient.getLogs({
                              resourceType: p.resourceType,
                              name: p.name,
                              namespace: p.namespace,
                              context: p.context,
                              allContainers: true,
                              tailLines: 100,
                          })
                        : Promise.resolve(undefined),
                    isPod
                        ? deps.kubeClient.getLogs({
                              resourceType: 'pod',
                              name: p.name,
                              namespace: p.namespace,
                              context: p.context,
                              previous: true,
                              allContainers: true,
                              tailLines: 100,
                          })
                        : Promise.resolve(undefined),
                ]);

                const sections: string[] = [
                    `# Diagnostic Bundle: ${eventKind}/${p.name}`,
                    `- **Context:** ${p.context || 'default'}`,
                    `- **Namespace:** ${p.namespace || 'cluster-scoped'}`,
                    `- **Generated:** ${new Date().toISOString()}`,
                    '',
                    '## Describe',
                    '```text',
                    describeRes.ok ? describeRes.data || '(empty)' : `Error: ${describeRes.error}`,
                    '```',
                    '',
                    '## Events',
                ];

                const events = eventsRes.ok ? eventsRes.data?.items || [] : [];
                if (events.length === 0) {
                    sections.push(eventsRes.ok ? '_No events found._' : `Error: ${eventsRes.error}`);
                } else {
                    for (const ev of events) {
                        sections.push(
                            `- **[${ev.type || 'Normal'}] ${ev.reason || '-'}**: ${ev.message || '-'}`
                        );
                    }
                }

                if (logsRes) {
                    sections.push(
                        '',
                        '## Recent Logs (tail 100)',
                        '```text',
                        logsRes.ok ? logsRes.data || '(no logs)' : `Error: ${logsRes.error}`,
                        '```'
                    );
                }

                if (prevLogsRes && prevLogsRes.ok && prevLogsRes.data) {
                    sections.push(
                        '',
                        '## Previous Container Logs (tail 100)',
                        '```text',
                        prevLogsRes.data,
                        '```'
                    );
                }

                const doc = await vscode.workspace.openTextDocument({
                    content: sections.join('\n'),
                    language: 'markdown',
                });
                await vscode.window.showTextDocument(doc, { preview: false });
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'portForward.start': {
                if (!deps.portForwardManager) {
                    sendError(webview, id, 'PortForwardManager is not configured');
                    break;
                }
                const p = params as RpcRequestMap['portForward.start'];
                const info = deps.portForwardManager.start(p);
                sendSuccess(webview, id, info);
                break;
            }
            case 'portForward.stop': {
                if (!deps.portForwardManager) {
                    sendError(webview, id, 'PortForwardManager is not configured');
                    break;
                }
                const p = params as RpcRequestMap['portForward.stop'];
                deps.portForwardManager.stop(p.id);
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'portForward.list': {
                const list = deps.portForwardManager ? deps.portForwardManager.list() : [];
                sendSuccess(webview, id, list);
                break;
            }
            case 'portForward.openBrowser': {
                const p = params as RpcRequestMap['portForward.openBrowser'];
                await vscode.env.openExternal(vscode.Uri.parse(`http://localhost:${p.localPort}`));
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'logs.startStream': {
                if (!deps.logStreamManager) {
                    sendError(webview, id, 'LogStreamManager is not configured');
                    break;
                }
                const p = params as RpcRequestMap['logs.startStream'];
                const streamId = deps.logStreamManager.startStream(webview, p);
                sendSuccess(webview, id, { streamId });
                break;
            }
            case 'logs.stopStream': {
                if (deps.logStreamManager) {
                    const p = params as RpcRequestMap['logs.stopStream'];
                    deps.logStreamManager.stopStream(p.streamId);
                }
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'helm.list': {
                const p = params as RpcRequestMap['helm.list'];
                const helm = deps.helmService ?? defaultHelmService;
                sendResult(webview, id, await helm.listReleases(p));
                break;
            }
            case 'helm.history': {
                const p = params as RpcRequestMap['helm.history'];
                const helm = deps.helmService ?? defaultHelmService;
                sendResult(webview, id, await helm.getHistory(p));
                break;
            }
            case 'helm.values': {
                const p = params as RpcRequestMap['helm.values'];
                const helm = deps.helmService ?? defaultHelmService;
                sendResult(webview, id, await helm.getValues(p));
                break;
            }
            case 'helm.manifest': {
                const p = params as RpcRequestMap['helm.manifest'];
                const helm = deps.helmService ?? defaultHelmService;
                sendResult(webview, id, await helm.getManifest(p));
                break;
            }
            case 'helm.diffRevisions': {
                if (!deps.diffProvider) {
                    sendError(webview, id, 'DiffContentProvider is not configured');
                    break;
                }
                const p = params as RpcRequestMap['helm.diffRevisions'];
                const helm = deps.helmService ?? defaultHelmService;
                const [resA, resB] = await Promise.all([
                    helm.getManifest({
                        release: p.release,
                        namespace: p.namespace,
                        context: p.context,
                        revision: p.revA,
                    }),
                    helm.getManifest({
                        release: p.release,
                        namespace: p.namespace,
                        context: p.context,
                        revision: p.revB,
                    }),
                ]);
                if (!resA.ok || !resB.ok) {
                    sendError(webview, id, resA.error || resB.error || 'Failed to load Helm manifests');
                    break;
                }
                await deps.diffProvider.openDiff({
                    title: `Helm Diff: ${p.release} (rev ${p.revA} ↔ rev ${p.revB})`,
                    leftLabel: `${p.release}-rev-${p.revA}`,
                    rightLabel: `${p.release}-rev-${p.revB}`,
                    leftContent: resA.data || '',
                    rightContent: resB.data || '',
                });
                sendSuccess(webview, id, undefined);
                break;
            }
            case 'helm.rollback': {
                const p = params as RpcRequestMap['helm.rollback'];
                const helm = deps.helmService ?? defaultHelmService;
                sendResult(webview, id, await helm.rollback(p));
                break;
            }
            case 'terminal.run': {
                const p = params as RpcRequestMap['terminal.run'];
                await runCommandTerminal(p.command);
                sendSuccess(webview, id, undefined);
                break;
            }
            default: {
                sendError(webview, id, `Unknown RPC method: ${String(method)}`);
                break;
            }
        }
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        sendError(webview, id, errorMessage);
    }
}

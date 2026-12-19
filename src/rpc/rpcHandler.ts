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
import { analyzeResource } from '../diagnostics/rootCauseAnalyzer';
import { handoverPromptToChat } from '../diagnostics/chatHandover';
import { inspectSecretObject } from '../support/secretInspector';
import { collectReferencedEnvSources, resolvePodEnvEntries } from '../support/envResolver';
import {
    analyzeIngressConnectivity,
    analyzeServiceConnectivity,
    parseExternalNameTarget,
} from '../diagnostics/connectivityChecker';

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
                const isService =
                    lowerType === 'service' || lowerType === 'services' || lowerType === 'svc';

                const [resourceRes, describeRes, eventsRes, logsRes, prevLogsRes, endpointsRes] =
                    await Promise.all([
                        deps.kubeClient.getResource<any>({
                            resourceType: p.resourceType,
                            name: p.name,
                            namespace: p.namespace,
                            context: p.context,
                            output: 'json',
                        }),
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
                        isService
                            ? deps.kubeClient.getResource<any>({
                                  resourceType: 'endpoints',
                                  name: p.name,
                                  namespace: p.namespace,
                                  context: p.context,
                                  output: 'json',
                              })
                            : Promise.resolve(undefined),
                    ]);

                let matchingPods: any[] | undefined;
                if (isService && resourceRes.ok && resourceRes.data?.spec?.selector) {
                    const selectorEntries = Object.entries(
                        resourceRes.data.spec.selector as Record<string, string>
                    );
                    if (selectorEntries.length > 0) {
                        const labelSelector = selectorEntries
                            .map(([k, v]) => `${k}=${v}`)
                            .join(',');
                        const podsRes = await deps.kubeClient.listResources<{ items?: any[] }>({
                            resourceType: 'pods',
                            namespace: p.namespace,
                            context: p.context,
                            labelSelector,
                        });
                        if (podsRes.ok) {
                            matchingPods = podsRes.data?.items || [];
                        }
                    }
                }

                const events = eventsRes.ok ? eventsRes.data?.items || [] : [];
                const { report, markdown } = analyzeResource({
                    resourceType: p.resourceType,
                    name: p.name,
                    displayKind: eventKind,
                    namespace: p.namespace,
                    context: p.context,
                    resource: resourceRes.ok ? resourceRes.data : undefined,
                    describe: describeRes.ok
                        ? describeRes.data || ''
                        : `Error: ${describeRes.error}`,
                    events,
                    logs: logsRes ? (logsRes.ok ? logsRes.data || '' : undefined) : undefined,
                    previousLogs:
                        prevLogsRes && prevLogsRes.ok && prevLogsRes.data
                            ? prevLogsRes.data
                            : undefined,
                    related: isService
                        ? {
                              endpoints: endpointsRes?.ok ? endpointsRes.data : undefined,
                              matchingPods,
                          }
                        : undefined,
                });

                if (p.openReport !== false) {
                    const doc = await vscode.workspace.openTextDocument({
                        content: markdown,
                        language: 'markdown',
                    });
                    await vscode.window.showTextDocument(doc, { preview: false });
                }

                sendSuccess(webview, id, report);
                break;
            }
            case 'ui.handoverToChat': {
                const p = params as RpcRequestMap['ui.handoverToChat'];
                const result = await handoverPromptToChat(p.prompt, p.resourceLabel);
                sendSuccess(webview, id, result);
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
            case 'secret.inspect': {
                const p = params as RpcRequestMap['secret.inspect'];
                const res = await deps.kubeClient.getResource<any>({
                    resourceType: 'secret',
                    name: p.name,
                    namespace: p.namespace,
                    context: p.context,
                    output: 'json',
                });
                if (!res.ok || !res.data) {
                    sendError(webview, id, res.error || 'Failed to load secret');
                    break;
                }
                sendSuccess(webview, id, inspectSecretObject(res.data));
                break;
            }
            case 'pod.inspectEnv': {
                const p = params as RpcRequestMap['pod.inspectEnv'];
                const podRes = await deps.kubeClient.getResource<any>({
                    resourceType: 'pod',
                    name: p.name,
                    namespace: p.namespace,
                    context: p.context,
                    output: 'json',
                });
                if (!podRes.ok || !podRes.data) {
                    sendError(webview, id, podRes.error || 'Failed to load pod');
                    break;
                }
                const refs = collectReferencedEnvSources(podRes.data);
                const configMaps = new Map<string, any>();
                const secrets = new Map<string, any>();
                const cmErrors = new Map<string, string>();
                const secretErrors = new Map<string, string>();

                await Promise.all([
                    ...refs.configMaps.map(async (cmName) => {
                        const res = await deps.kubeClient.getResource<any>({
                            resourceType: 'configmap',
                            name: cmName,
                            namespace: p.namespace,
                            context: p.context,
                            output: 'json',
                        });
                        if (res.ok && res.data) {
                            configMaps.set(cmName, res.data);
                        } else {
                            cmErrors.set(cmName, res.error || 'Failed to load ConfigMap');
                        }
                    }),
                    ...refs.secrets.map(async (secretName) => {
                        const res = await deps.kubeClient.getResource<any>({
                            resourceType: 'secret',
                            name: secretName,
                            namespace: p.namespace,
                            context: p.context,
                            output: 'json',
                        });
                        if (res.ok && res.data) {
                            secrets.set(secretName, res.data);
                        } else {
                            secretErrors.set(secretName, res.error || 'Failed to load Secret');
                        }
                    }),
                ]);

                const entries = resolvePodEnvEntries(podRes.data, configMaps, secrets, {
                    configMaps: cmErrors,
                    secrets: secretErrors,
                });
                sendSuccess(webview, id, entries);
                break;
            }
            case 'connectivity.check': {
                const p = params as RpcRequestMap['connectivity.check'];
                const targetNs = p.namespace || 'default';
                const sourceNs = p.sourceNamespace || targetNs;

                const sourceNsRes = await deps.kubeClient.getResource<any>({
                    resourceType: 'namespace',
                    name: sourceNs,
                    context: p.context,
                    output: 'json',
                });
                const sourceNamespaceLabels: Record<string, string> | undefined =
                    sourceNsRes.ok && sourceNsRes.data?.metadata?.labels
                        ? sourceNsRes.data.metadata.labels
                        : undefined;

                if (p.targetKind === 'Service') {
                    const [svcRes, ingRes, podsRes, epRes, npRes] = await Promise.all([
                        deps.kubeClient.getResource<any>({
                            resourceType: 'service',
                            name: p.name,
                            namespace: targetNs,
                            context: p.context,
                            output: 'json',
                        }),
                        deps.kubeClient.listResources<{ items?: any[] }>({
                            resourceType: 'ingresses',
                            namespace: targetNs,
                            context: p.context,
                        }),
                        deps.kubeClient.listResources<{ items?: any[] }>({
                            resourceType: 'pods',
                            namespace: targetNs,
                            context: p.context,
                        }),
                        deps.kubeClient.getResource<any>({
                            resourceType: 'endpoints',
                            name: p.name,
                            namespace: targetNs,
                            context: p.context,
                            output: 'json',
                        }),
                        deps.kubeClient.listResources<{ items?: any[] }>({
                            resourceType: 'networkpolicies',
                            namespace: targetNs,
                            context: p.context,
                        }),
                    ]);

                    if (!svcRes.ok || !svcRes.data) {
                        sendError(webview, id, svcRes.error || `Failed to load Service/${p.name}`);
                        break;
                    }

                    const ingresses = ingRes.ok ? ingRes.data?.items || [] : [];
                    const matchingIngresses = ingresses.filter((ing) =>
                        (Array.isArray(ing?.spec?.rules) ? ing.spec.rules : []).some((rule: any) =>
                            (Array.isArray(rule?.http?.paths) ? rule.http.paths : []).some(
                                (pathObj: any) => pathObj?.backend?.service?.name === p.name
                            )
                        )
                    );

                    const tlsSecretNames = Array.from(
                        new Set(
                            matchingIngresses.flatMap((ing) =>
                                (Array.isArray(ing?.spec?.tls) ? ing.spec.tls : [])
                                    .map((t: any) => t?.secretName)
                                    .filter((n: unknown): n is string => typeof n === 'string' && n.length > 0)
                            )
                        )
                    );

                    const secretsByName = new Map<string, any>();
                    await Promise.all(
                        tlsSecretNames.map(async (secretName) => {
                            const sRes = await deps.kubeClient.getResource<any>({
                                resourceType: 'secret',
                                name: secretName,
                                namespace: targetNs,
                                context: p.context,
                                output: 'json',
                            });
                            if (sRes.ok && sRes.data) {
                                secretsByName.set(secretName, sRes.data);
                            }
                        })
                    );

                    let externalTarget:
                        | {
                              serviceName: string;
                              namespace: string;
                              service?: any;
                              pods: any[];
                              endpoints?: any;
                              networkPolicies: any[];
                          }
                        | undefined;

                    if (svcRes.data?.spec?.type === 'ExternalName') {
                        const parsed = parseExternalNameTarget(svcRes.data?.spec?.externalName);
                        if (parsed) {
                            const [extSvcRes, extPodsRes, extEpRes, extNpRes] = await Promise.all([
                                deps.kubeClient.getResource<any>({
                                    resourceType: 'service',
                                    name: parsed.serviceName,
                                    namespace: parsed.namespace,
                                    context: p.context,
                                    output: 'json',
                                }),
                                deps.kubeClient.listResources<{ items?: any[] }>({
                                    resourceType: 'pods',
                                    namespace: parsed.namespace,
                                    context: p.context,
                                }),
                                deps.kubeClient.getResource<any>({
                                    resourceType: 'endpoints',
                                    name: parsed.serviceName,
                                    namespace: parsed.namespace,
                                    context: p.context,
                                    output: 'json',
                                }),
                                deps.kubeClient.listResources<{ items?: any[] }>({
                                    resourceType: 'networkpolicies',
                                    namespace: parsed.namespace,
                                    context: p.context,
                                }),
                            ]);
                            externalTarget = {
                                serviceName: parsed.serviceName,
                                namespace: parsed.namespace,
                                service: extSvcRes.ok ? extSvcRes.data : undefined,
                                pods: extPodsRes.ok ? extPodsRes.data?.items || [] : [],
                                endpoints: extEpRes.ok ? extEpRes.data : undefined,
                                networkPolicies: extNpRes.ok ? extNpRes.data?.items || [] : [],
                            };
                        }
                    }

                    const report = analyzeServiceConnectivity({
                        service: svcRes.data,
                        namespace: targetNs,
                        sourceNamespace: sourceNs,
                        sourceNamespaceLabels,
                        ingresses,
                        secretsByName,
                        pods: podsRes.ok ? podsRes.data?.items || [] : [],
                        endpoints: epRes.ok ? epRes.data : undefined,
                        networkPolicies: npRes.ok ? npRes.data?.items || [] : [],
                        externalTarget,
                    });
                    sendSuccess(webview, id, report);
                    break;
                }

                // targetKind === 'Ingress'
                const [ingRes, podsRes, npRes] = await Promise.all([
                    deps.kubeClient.getResource<any>({
                        resourceType: 'ingress',
                        name: p.name,
                        namespace: targetNs,
                        context: p.context,
                        output: 'json',
                    }),
                    deps.kubeClient.listResources<{ items?: any[] }>({
                        resourceType: 'pods',
                        namespace: targetNs,
                        context: p.context,
                    }),
                    deps.kubeClient.listResources<{ items?: any[] }>({
                        resourceType: 'networkpolicies',
                        namespace: targetNs,
                        context: p.context,
                    }),
                ]);

                if (!ingRes.ok || !ingRes.data) {
                    sendError(webview, id, ingRes.error || `Failed to load Ingress/${p.name}`);
                    break;
                }

                const backendSvcNames: string[] = Array.from(
                    new Set<string>(
                        (Array.isArray(ingRes.data?.spec?.rules) ? ingRes.data.spec.rules : []).flatMap(
                            (rule: any) =>
                                (Array.isArray(rule?.http?.paths) ? rule.http.paths : [])
                                    .map((pathObj: any) => pathObj?.backend?.service?.name)
                                    .filter((n: unknown): n is string => typeof n === 'string' && n.length > 0)
                        )
                    )
                );

                const tlsSecretNames: string[] = Array.from(
                    new Set<string>(
                        (Array.isArray(ingRes.data?.spec?.tls) ? ingRes.data.spec.tls : [])
                            .map((t: any) => t?.secretName)
                            .filter((n: unknown): n is string => typeof n === 'string' && n.length > 0)
                    )
                );

                const servicesByName = new Map<string, any>();
                const endpointsByName = new Map<string, any>();
                const secretsByName = new Map<string, any>();

                await Promise.all([
                    ...backendSvcNames.map(async (sName) => {
                        const [sRes, eRes] = await Promise.all([
                            deps.kubeClient.getResource<any>({
                                resourceType: 'service',
                                name: sName,
                                namespace: targetNs,
                                context: p.context,
                                output: 'json',
                            }),
                            deps.kubeClient.getResource<any>({
                                resourceType: 'endpoints',
                                name: sName,
                                namespace: targetNs,
                                context: p.context,
                                output: 'json',
                            }),
                        ]);
                        if (sRes.ok && sRes.data) {servicesByName.set(sName, sRes.data);}
                        if (eRes.ok && eRes.data) {endpointsByName.set(sName, eRes.data);}
                    }),
                    ...tlsSecretNames.map(async (secName) => {
                        const sRes = await deps.kubeClient.getResource<any>({
                            resourceType: 'secret',
                            name: secName,
                            namespace: targetNs,
                            context: p.context,
                            output: 'json',
                        });
                        if (sRes.ok && sRes.data) {secretsByName.set(secName, sRes.data);}
                    }),
                ]);

                const report = analyzeIngressConnectivity({
                    ingress: ingRes.data,
                    namespace: targetNs,
                    sourceNamespace: sourceNs,
                    sourceNamespaceLabels,
                    servicesByName,
                    endpointsByName,
                    secretsByName,
                    pods: podsRes.ok ? podsRes.data?.items || [] : [],
                    networkPolicies: npRes.ok ? npRes.data?.items || [] : [],
                });
                sendSuccess(webview, id, report);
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

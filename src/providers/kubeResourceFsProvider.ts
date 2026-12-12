import * as vscode from 'vscode';
import { KubeClient } from '../k8s/kubeClient';

export const KUBE_RESOURCE_SCHEME = 'kube-helper';
export const KUBE_ORIGINAL_SCHEME = 'kube-helper-orig';

const CLUSTER_SCOPE_SEGMENT = '_cluster';

export interface ParsedKubeResourceUri {
    context?: string;
    namespace?: string;
    resourceType: string;
    name: string;
}

export function buildKubeResourceUri(params: {
    context?: string;
    namespace?: string;
    resourceType: string;
    name: string;
}): vscode.Uri {
    const ctxSeg = encodeURIComponent(params.context || '_default');
    const nsSeg = encodeURIComponent(params.namespace || CLUSTER_SCOPE_SEGMENT);
    const typeSeg = encodeURIComponent(params.resourceType);
    const nameSeg = encodeURIComponent(`${params.name}.yaml`);

    return vscode.Uri.from({
        scheme: KUBE_RESOURCE_SCHEME,
        path: `/${ctxSeg}/${nsSeg}/${typeSeg}/${nameSeg}`,
    });
}

export function parseKubeResourceUri(uri: vscode.Uri): ParsedKubeResourceUri {
    const parts = uri.path.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts.length < 4) {
        throw vscode.FileSystemError.FileNotFound(uri);
    }
    const [ctxSeg, nsSeg, resourceType, fileName] = parts;
    const name = fileName.endsWith('.yaml') ? fileName.slice(0, -5) : fileName;

    return {
        context: ctxSeg === '_default' ? undefined : ctxSeg,
        namespace: nsSeg === CLUSTER_SCOPE_SEGMENT ? undefined : nsSeg,
        resourceType,
        name,
    };
}

export class KubeOriginalContentProvider implements vscode.TextDocumentContentProvider {
    private contents = new Map<string, string>();
    private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri>();
    readonly onDidChange = this._onDidChange.event;

    setOriginal(resourceUri: vscode.Uri, yaml: string): vscode.Uri {
        const origUri = resourceUri.with({ scheme: KUBE_ORIGINAL_SCHEME });
        this.contents.set(origUri.toString(), yaml);
        this._onDidChange.fire(origUri);
        return origUri;
    }

    provideTextDocumentContent(uri: vscode.Uri): string {
        return this.contents.get(uri.toString()) ?? '';
    }
}

export class KubeResourceFileSystemProvider implements vscode.FileSystemProvider {
    private readonly _onDidChangeFile = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
    readonly onDidChangeFile: vscode.Event<vscode.FileChangeEvent[]> = this._onDidChangeFile.event;

    private originalYaml = new Map<string, string>();

    constructor(
        private readonly kubeClient: KubeClient,
        private readonly originalContentProvider: KubeOriginalContentProvider
    ) {}

    watch(): vscode.Disposable {
        return new vscode.Disposable(() => {});
    }

    stat(uri: vscode.Uri): vscode.FileStat {
        const cached = this.originalYaml.get(uri.toString());
        return {
            type: vscode.FileType.File,
            ctime: 0,
            mtime: Date.now(),
            size: cached ? Buffer.byteLength(cached, 'utf8') : 0,
        };
    }

    readDirectory(): [string, vscode.FileType][] {
        return [];
    }

    createDirectory(): void {
        throw vscode.FileSystemError.NoPermissions('Directories are not supported');
    }

    async readFile(uri: vscode.Uri): Promise<Uint8Array> {
        const parsed = parseKubeResourceUri(uri);
        const res = await this.kubeClient.getResource<string>({
            resourceType: parsed.resourceType,
            name: parsed.name,
            namespace: parsed.namespace,
            context: parsed.context,
            output: 'yaml',
        });

        if (!res.ok || typeof res.data !== 'string') {
            throw vscode.FileSystemError.Unavailable(res.error || 'Failed to read Kubernetes resource');
        }

        const yamlText = res.data;
        this.originalYaml.set(uri.toString(), yamlText);
        this.originalContentProvider.setOriginal(uri, yamlText);
        return Buffer.from(yamlText, 'utf8');
    }

    async writeFile(
        uri: vscode.Uri,
        content: Uint8Array,
        _options: { create: boolean; overwrite: boolean }
    ): Promise<void> {
        const parsed = parseKubeResourceUri(uri);
        const newYaml = Buffer.from(content).toString('utf8');

        const dryRunRes = await this.kubeClient.applyManifest({
            yaml: newYaml,
            context: parsed.context,
            namespace: parsed.namespace,
            dryRun: true,
        });

        if (!dryRunRes.ok) {
            vscode.window.showErrorMessage(
                `Server dry-run failed for ${parsed.resourceType}/${parsed.name}: ${dryRunRes.error}`
            );
            throw vscode.FileSystemError.Unavailable(dryRunRes.error || 'Dry-run validation failed');
        }

        const previousYaml = this.originalYaml.get(uri.toString()) ?? '';
        const origUri = this.originalContentProvider.setOriginal(uri, previousYaml);

        await vscode.commands.executeCommand(
            'vscode.diff',
            origUri,
            uri,
            `Preview Changes: ${parsed.resourceType}/${parsed.name}`
        );

        const choice = await vscode.window.showInformationMessage(
            `Apply changes to ${parsed.resourceType}/${parsed.name}?`,
            { modal: false },
            'Apply',
            'Cancel'
        );

        if (choice !== 'Apply') {
            throw vscode.FileSystemError.NoPermissions('Apply cancelled by user');
        }

        const applyRes = await this.kubeClient.applyManifest({
            yaml: newYaml,
            context: parsed.context,
            namespace: parsed.namespace,
            dryRun: false,
        });

        if (!applyRes.ok) {
            vscode.window.showErrorMessage(
                `Failed to apply ${parsed.resourceType}/${parsed.name}: ${applyRes.error}`
            );
            throw vscode.FileSystemError.Unavailable(applyRes.error || 'Apply failed');
        }

        this.originalYaml.set(uri.toString(), newYaml);
        this.originalContentProvider.setOriginal(uri, newYaml);
        this._onDidChangeFile.fire([{ type: vscode.FileChangeType.Changed, uri }]);
        vscode.window.showInformationMessage(
            applyRes.data || `Applied ${parsed.resourceType}/${parsed.name}`
        );
    }

    delete(): void {
        throw vscode.FileSystemError.NoPermissions('Use the Delete button in Kube Helper to remove resources');
    }

    rename(): void {
        throw vscode.FileSystemError.NoPermissions('Renaming Kubernetes resources is not supported');
    }
}

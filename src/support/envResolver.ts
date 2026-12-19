import { EnvResolveStatus, ResolvedEnvEntry } from '../../common/rpcTypes';
import { isSensitiveKeyName } from '../diagnostics/secretRedactor';
import { decodeSecretBase64 } from './secretInspector';

export interface EnvReferenceErrors {
    configMaps: Map<string, string>;
    secrets: Map<string, string>;
}

interface ContainerGroup {
    type: 'init' | 'container' | 'ephemeral';
    containers: any[];
}

function getContainerGroups(pod: any): ContainerGroup[] {
    return [
        {
            type: 'init',
            containers: Array.isArray(pod?.spec?.initContainers) ? pod.spec.initContainers : [],
        },
        {
            type: 'container',
            containers: Array.isArray(pod?.spec?.containers) ? pod.spec.containers : [],
        },
        {
            type: 'ephemeral',
            containers: Array.isArray(pod?.spec?.ephemeralContainers)
                ? pod.spec.ephemeralContainers
                : [],
        },
    ];
}

function isNotFoundError(err: string | undefined): boolean {
    if (!err) {
        return false;
    }
    return /notfound|not found/i.test(err);
}

/**
 * Collects unique ConfigMap and Secret names referenced by a Pod's `env` and `envFrom`.
 */
export function collectReferencedEnvSources(pod: any): {
    configMaps: string[];
    secrets: string[];
} {
    const cmSet = new Set<string>();
    const secretSet = new Set<string>();

    for (const group of getContainerGroups(pod)) {
        for (const c of group.containers) {
            const envFrom: any[] = Array.isArray(c?.envFrom) ? c.envFrom : [];
            for (const src of envFrom) {
                if (typeof src?.configMapRef?.name === 'string') {
                    cmSet.add(src.configMapRef.name);
                }
                if (typeof src?.secretRef?.name === 'string') {
                    secretSet.add(src.secretRef.name);
                }
            }
            const env: any[] = Array.isArray(c?.env) ? c.env : [];
            for (const e of env) {
                if (typeof e?.valueFrom?.configMapKeyRef?.name === 'string') {
                    cmSet.add(e.valueFrom.configMapKeyRef.name);
                }
                if (typeof e?.valueFrom?.secretKeyRef?.name === 'string') {
                    secretSet.add(e.valueFrom.secretKeyRef.name);
                }
            }
        }
    }

    return {
        configMaps: Array.from(cmSet),
        secrets: Array.from(secretSet),
    };
}

function missingStatus(optional: boolean): EnvResolveStatus {
    return optional ? 'optional_missing' : 'missing_resource';
}

function missingKeyStatus(optional: boolean): EnvResolveStatus {
    return optional ? 'optional_missing' : 'missing_key';
}

/**
 * Resolves all container `envFrom` and `env` entries against fetched ConfigMaps and Secrets.
 */
export function resolvePodEnvEntries(
    pod: any,
    configMaps: Map<string, any>,
    secrets: Map<string, any>,
    errors: EnvReferenceErrors
): ResolvedEnvEntry[] {
    const entries: ResolvedEnvEntry[] = [];

    for (const group of getContainerGroups(pod)) {
        for (const c of group.containers) {
            const containerName = typeof c?.name === 'string' ? c.name : 'container';

            // envFrom sources
            const envFrom: any[] = Array.isArray(c?.envFrom) ? c.envFrom : [];
            for (const src of envFrom) {
                const prefix = typeof src?.prefix === 'string' ? src.prefix : '';
                if (src?.configMapRef?.name) {
                    const cmName: string = src.configMapRef.name;
                    const optional = Boolean(src.configMapRef.optional);
                    const cm = configMaps.get(cmName);
                    if (!cm) {
                        const err = errors.configMaps.get(cmName);
                        const notFound = !err || isNotFoundError(err);
                        entries.push({
                            container: containerName,
                            containerType: group.type,
                            name: `${prefix}*`,
                            sourceKind: 'configMapRef',
                            sourceRef: `ConfigMap/${cmName}`,
                            isSensitive: false,
                            optional,
                            status: notFound ? missingStatus(optional) : 'error',
                            statusDetail: notFound
                                ? `ConfigMap "${cmName}" not found`
                                : err,
                        });
                    } else {
                        const data: Record<string, string> =
                            cm.data && typeof cm.data === 'object' ? cm.data : {};
                        const keys = Object.keys(data);
                        if (keys.length === 0) {
                            entries.push({
                                container: containerName,
                                containerType: group.type,
                                name: `${prefix}(empty)`,
                                sourceKind: 'configMapRef',
                                sourceRef: `ConfigMap/${cmName}`,
                                isSensitive: false,
                                optional,
                                status: 'resolved',
                                statusDetail: `ConfigMap "${cmName}" has no keys`,
                            });
                        } else {
                            for (const key of keys) {
                                const varName = `${prefix}${key}`;
                                entries.push({
                                    container: containerName,
                                    containerType: group.type,
                                    name: varName,
                                    sourceKind: 'configMapRef',
                                    sourceRef: `ConfigMap/${cmName} [${key}]`,
                                    value: String(data[key]),
                                    isSensitive: isSensitiveKeyName(varName),
                                    optional,
                                    status: 'resolved',
                                });
                            }
                        }
                    }
                } else if (src?.secretRef?.name) {
                    const secretName: string = src.secretRef.name;
                    const optional = Boolean(src.secretRef.optional);
                    const secret = secrets.get(secretName);
                    if (!secret) {
                        const err = errors.secrets.get(secretName);
                        const notFound = !err || isNotFoundError(err);
                        entries.push({
                            container: containerName,
                            containerType: group.type,
                            name: `${prefix}*`,
                            sourceKind: 'secretRef',
                            sourceRef: `Secret/${secretName}`,
                            isSensitive: true,
                            optional,
                            status: notFound ? missingStatus(optional) : 'error',
                            statusDetail: notFound
                                ? `Secret "${secretName}" not found`
                                : err,
                        });
                    } else {
                        const data: Record<string, string> =
                            secret.data && typeof secret.data === 'object' ? secret.data : {};
                        const keys = Object.keys(data);
                        if (keys.length === 0) {
                            entries.push({
                                container: containerName,
                                containerType: group.type,
                                name: `${prefix}(empty)`,
                                sourceKind: 'secretRef',
                                sourceRef: `Secret/${secretName}`,
                                isSensitive: true,
                                optional,
                                status: 'resolved',
                                statusDetail: `Secret "${secretName}" has no keys`,
                            });
                        } else {
                            for (const key of keys) {
                                const decoded = decodeSecretBase64(String(data[key]));
                                entries.push({
                                    container: containerName,
                                    containerType: group.type,
                                    name: `${prefix}${key}`,
                                    sourceKind: 'secretRef',
                                    sourceRef: `Secret/${secretName} [${key}]`,
                                    value: decoded.isBinary ? undefined : decoded.text,
                                    isSensitive: true,
                                    optional,
                                    status: 'resolved',
                                    isBinary: decoded.isBinary,
                                    byteLength: decoded.byteLength,
                                });
                            }
                        }
                    }
                }
            }

            // explicit env entries
            const env: any[] = Array.isArray(c?.env) ? c.env : [];
            for (const e of env) {
                const name = typeof e?.name === 'string' ? e.name : '';
                if (!e?.valueFrom) {
                    const value = e?.value !== undefined ? String(e.value) : '';
                    entries.push({
                        container: containerName,
                        containerType: group.type,
                        name,
                        sourceKind: 'literal',
                        sourceRef: 'Literal',
                        value,
                        isSensitive: isSensitiveKeyName(name),
                        optional: false,
                        status: 'resolved',
                    });
                    continue;
                }

                if (e.valueFrom.configMapKeyRef) {
                    const ref = e.valueFrom.configMapKeyRef;
                    const cmName: string = ref.name;
                    const key: string = ref.key;
                    const optional = Boolean(ref.optional);
                    const cm = configMaps.get(cmName);
                    if (!cm) {
                        const err = errors.configMaps.get(cmName);
                        const notFound = !err || isNotFoundError(err);
                        entries.push({
                            container: containerName,
                            containerType: group.type,
                            name,
                            sourceKind: 'configMapKey',
                            sourceRef: `ConfigMap/${cmName} [${key}]`,
                            isSensitive: isSensitiveKeyName(name),
                            optional,
                            status: notFound ? missingStatus(optional) : 'error',
                            statusDetail: notFound ? `ConfigMap "${cmName}" not found` : err,
                        });
                    } else if (
                        !cm.data ||
                        !Object.prototype.hasOwnProperty.call(cm.data, key)
                    ) {
                        entries.push({
                            container: containerName,
                            containerType: group.type,
                            name,
                            sourceKind: 'configMapKey',
                            sourceRef: `ConfigMap/${cmName} [${key}]`,
                            isSensitive: isSensitiveKeyName(name),
                            optional,
                            status: missingKeyStatus(optional),
                            statusDetail: `Key "${key}" missing in ConfigMap "${cmName}"`,
                        });
                    } else {
                        entries.push({
                            container: containerName,
                            containerType: group.type,
                            name,
                            sourceKind: 'configMapKey',
                            sourceRef: `ConfigMap/${cmName} [${key}]`,
                            value: String(cm.data[key]),
                            isSensitive: isSensitiveKeyName(name),
                            optional,
                            status: 'resolved',
                        });
                    }
                } else if (e.valueFrom.secretKeyRef) {
                    const ref = e.valueFrom.secretKeyRef;
                    const secretName: string = ref.name;
                    const key: string = ref.key;
                    const optional = Boolean(ref.optional);
                    const secret = secrets.get(secretName);
                    if (!secret) {
                        const err = errors.secrets.get(secretName);
                        const notFound = !err || isNotFoundError(err);
                        entries.push({
                            container: containerName,
                            containerType: group.type,
                            name,
                            sourceKind: 'secretKey',
                            sourceRef: `Secret/${secretName} [${key}]`,
                            isSensitive: true,
                            optional,
                            status: notFound ? missingStatus(optional) : 'error',
                            statusDetail: notFound ? `Secret "${secretName}" not found` : err,
                        });
                    } else if (
                        !secret.data ||
                        !Object.prototype.hasOwnProperty.call(secret.data, key)
                    ) {
                        entries.push({
                            container: containerName,
                            containerType: group.type,
                            name,
                            sourceKind: 'secretKey',
                            sourceRef: `Secret/${secretName} [${key}]`,
                            isSensitive: true,
                            optional,
                            status: missingKeyStatus(optional),
                            statusDetail: `Key "${key}" missing in Secret "${secretName}"`,
                        });
                    } else {
                        const decoded = decodeSecretBase64(String(secret.data[key]));
                        entries.push({
                            container: containerName,
                            containerType: group.type,
                            name,
                            sourceKind: 'secretKey',
                            sourceRef: `Secret/${secretName} [${key}]`,
                            value: decoded.isBinary ? undefined : decoded.text,
                            isSensitive: true,
                            optional,
                            status: 'resolved',
                            isBinary: decoded.isBinary,
                            byteLength: decoded.byteLength,
                        });
                    }
                } else if (e.valueFrom.fieldRef) {
                    entries.push({
                        container: containerName,
                        containerType: group.type,
                        name,
                        sourceKind: 'fieldRef',
                        sourceRef: `fieldRef: ${e.valueFrom.fieldRef.fieldPath || '-'}`,
                        isSensitive: false,
                        optional: false,
                        status: 'dynamic',
                        statusDetail: 'Populated by Kubernetes downward API at runtime',
                    });
                } else if (e.valueFrom.resourceFieldRef) {
                    entries.push({
                        container: containerName,
                        containerType: group.type,
                        name,
                        sourceKind: 'resourceFieldRef',
                        sourceRef: `resourceFieldRef: ${e.valueFrom.resourceFieldRef.resource || '-'}`,
                        isSensitive: false,
                        optional: false,
                        status: 'dynamic',
                        statusDetail: 'Populated from container resource limits/requests at runtime',
                    });
                } else {
                    entries.push({
                        container: containerName,
                        containerType: group.type,
                        name,
                        sourceKind: 'unknown',
                        sourceRef: 'valueFrom',
                        isSensitive: isSensitiveKeyName(name),
                        optional: false,
                        status: 'dynamic',
                    });
                }
            }
        }
    }

    return entries;
}

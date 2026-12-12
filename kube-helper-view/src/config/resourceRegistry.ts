import type { Router } from 'vue-router';
import { globalStore } from '@src/store/store';
import type { K8sResource } from '@src/types/k8s.type';

export interface PrimaryOwner {
    name: string;
    kind: string;
}

export interface ResourceColumn<Row = Record<string, any>> {
    field: string;
    header: string;
    type?: 'text' | 'link' | 'owner' | 'tag' | 'truncated';
    minWidth?: string;
    sortable?: boolean;
    label?: (row: Row) => string;
    tooltip?: (row: Row) => string | undefined;
    onClick?: (row: Row, router: Router) => void;
    severity?: (row: Row) => string;
    maxLength?: number;
}

export interface ResourceTableConfig<Row = Record<string, any>> {
    key: string;
    resourceType: string;
    label: string;
    namespaced: boolean;
    rowsPerPage?: number;
    dataKey?: string;
    emptyMessage: string;
    loadingMessage: string;
    mapItem: (item: K8sResource, formatAge: (ts?: string) => string) => Row;
    columns: ResourceColumn<Row>[];
}

function getPrimaryOwner(item: K8sResource): PrimaryOwner | null {
    const owners =
        item.metadata?.ownerReferences
            ?.filter((ref) => ref.controller === true)
            .map((ref) => ({ name: ref.name, kind: ref.kind })) ?? [];
    return owners.length > 0 ? owners[0] : null;
}

function ensureNamespaceForRow(namespace: string): void {
    if (globalStore.namespace === null && namespace) {
        globalStore.setNamespace(namespace);
    }
}

export const RESOURCE_REGISTRY: Record<string, ResourceTableConfig> = {
    namespaces: {
        key: 'namespaces',
        resourceType: 'namespaces',
        label: 'namespaces',
        namespaced: false,
        rowsPerPage: 10,
        emptyMessage: 'No namespace found.',
        loadingMessage: 'Loading namespaces. Please wait.',
        mapItem: (item, formatAge) => ({
            name: item.metadata?.name || '-',
            status: item.status?.phase || '-',
            age: formatAge(item.metadata?.creationTimestamp),
            timestamp: item.metadata?.creationTimestamp || '',
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) =>
                    router.push({ name: 'namespaceoverview', params: { namespace: row.name } }),
            },
            { field: 'status', header: 'Status' },
            { field: 'age', header: 'Age' },
        ],
    },

    nodes: {
        key: 'nodes',
        resourceType: 'nodes',
        label: 'nodes',
        namespaced: false,
        rowsPerPage: 10,
        emptyMessage: 'No nodes found.',
        loadingMessage: 'Loading nodes. Please wait.',
        mapItem: (item, formatAge) => {
            const conditions = item.status?.conditions || [];
            const lastCondition = conditions[conditions.length - 1];
            const status = lastCondition?.status === 'True' ? 'Ready' : 'Not Ready';
            const roleKeys = Object.keys(item.metadata?.labels || {})
                .filter((key) => key.startsWith('node-role.kubernetes.io/'))
                .map((key) => key.replace('node-role.kubernetes.io/', ''));

            return {
                name: item.metadata?.name || '-',
                status,
                roles: roleKeys.join(','),
                age: formatAge(item.metadata?.creationTimestamp),
                version: item.status?.nodeInfo?.kubeletVersion || '-',
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) =>
                    router.push({ name: 'nodeoverview', params: { nodename: row.name } }),
            },
            { field: 'status', header: 'Status' },
            { field: 'roles', header: 'Roles' },
            { field: 'age', header: 'Age' },
            { field: 'version', header: 'Version' },
        ],
    },

    pv: {
        key: 'pv',
        resourceType: 'pv',
        label: 'persistent volumes',
        namespaced: false,
        rowsPerPage: 5,
        emptyMessage: 'No pv found.',
        loadingMessage: 'Loading pv. Please wait.',
        mapItem: (item, formatAge) => ({
            name: item.metadata?.name || '-',
            capacity: item.spec?.capacity?.storage || '0',
            accessModes: item.spec?.accessModes?.join(', ') || 'N/A',
            persistentVolumeReclaimPolicy: item.spec?.persistentVolumeReclaimPolicy || '-',
            status: item.status?.phase || '-',
            claim: `${item.spec?.claimRef?.namespace || 'default'}/${item.spec?.claimRef?.name || 'N/A'}`,
            storageClassName: item.spec?.storageClassName || '-',
            volAttributionClass: item.spec?.volumeAttributesClassName || '<unset>',
            reason: item.status?.reason || '',
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            { field: 'name', header: 'Name' },
            { field: 'capacity', header: 'Capacity' },
            { field: 'accessModes', header: 'Access Mode' },
            { field: 'persistentVolumeReclaimPolicy', header: 'Reclaim Policy' },
            { field: 'status', header: 'Status' },
            { field: 'claim', header: 'Claim' },
            { field: 'storageClassName', header: 'Storage Class' },
            { field: 'volAttributionClass', header: 'Vol attribution class' },
            { field: 'reason', header: 'Reason' },
            { field: 'age', header: 'Age' },
        ],
    },

    clusterroles: {
        key: 'clusterroles',
        resourceType: 'clusterroles',
        label: 'cluster roles',
        namespaced: false,
        rowsPerPage: 5,
        emptyMessage: 'No cluster roles found.',
        loadingMessage: 'Loading cluster roles. Please wait.',
        mapItem: (item) => ({
            name: item.metadata?.name || '',
            createdAt: item.metadata?.creationTimestamp || new Date().toISOString(),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) =>
                    router.push({ name: 'clusterRoleoverview', params: { crname: row.name } }),
            },
            { field: 'createdAt', header: 'Created at' },
        ],
    },

    clusterrolebindings: {
        key: 'clusterrolebindings',
        resourceType: 'clusterrolebindings',
        label: 'cluster role bindings',
        namespaced: false,
        rowsPerPage: 5,
        emptyMessage: 'No cluster role bindings found.',
        loadingMessage: 'Loading cluster role bindings. Please wait.',
        mapItem: (item, formatAge) => {
            const subjects = item.subjects || [];
            const users = subjects
                .filter((sub: any) => sub?.kind === 'User')
                .map((sub: any) => sub.name)
                .join(', ');
            const groups = subjects
                .filter((sub: any) => sub?.kind === 'Group')
                .map((sub: any) => sub.name)
                .join(', ');
            return {
                name: item.metadata?.name || '',
                roleref: {
                    name: item.roleRef?.name || '',
                    kind: item.roleRef?.kind || '',
                },
                users,
                groups,
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) =>
                    router.push({ name: 'clusterRoleBindoverview', params: { crbname: row.name } }),
            },
            {
                field: 'role',
                header: 'Role',
                type: 'link',
                label: (row) => `${row.roleref.kind}/${row.roleref.name}`,
                onClick: (row, router) => {
                    if (row.roleref.kind.toLowerCase() === 'clusterrole') {
                        router.push({ name: 'clusterRoleoverview', params: { crname: row.roleref.name } });
                    }
                },
            },
            { field: 'users', header: 'Users' },
            { field: 'groups', header: 'Groups' },
            { field: 'age', header: 'Age' },
        ],
    },

    sc: {
        key: 'sc',
        resourceType: 'sc',
        label: 'storage classes',
        namespaced: false,
        rowsPerPage: 5,
        emptyMessage: 'No storage class found.',
        loadingMessage: 'Loading sc. Please wait.',
        mapItem: (item, formatAge) => ({
            name: item.metadata?.name || '-',
            provisioner: item.provisioner || '-',
            reclaimPolicy: item.reclaimPolicy || '-',
            volBindingMode: item.volumeBindingMode || '-',
            allowVolumeExpansion: item.allowVolumeExpansion ? 'true' : 'false',
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            { field: 'name', header: 'Name' },
            { field: 'provisioner', header: 'Provisioner' },
            { field: 'reclaimPolicy', header: 'Reclaim Policy' },
            { field: 'volBindingMode', header: 'Vol Binding mode' },
            { field: 'allowVolumeExpansion', header: 'Allow Vol Expansion' },
            { field: 'age', header: 'Age' },
        ],
    },

    ingressclass: {
        key: 'ingressclass',
        resourceType: 'ingressclass',
        label: 'ingress classes',
        namespaced: false,
        rowsPerPage: 5,
        emptyMessage: 'No ingress class found.',
        loadingMessage: 'Loading ingress classes. Please wait.',
        mapItem: (item, formatAge) => ({
            name: item.metadata?.name || '-',
            controller: item.spec?.controller || '-',
            parameters: item.spec?.parameters?.name ?? '',
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            { field: 'name', header: 'Name' },
            { field: 'controller', header: 'Controller' },
            { field: 'parameters', header: 'Parameters' },
            { field: 'age', header: 'Age' },
        ],
    },

    pods: {
        key: 'pods',
        resourceType: 'pod',
        label: 'pods',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No pods found.',
        loadingMessage: 'Loading pods. Please wait.',
        mapItem: (item, formatAge) => {
            let readyInitContainers = 0;
            let readyInitContainersTotal = 0;
            let initContainerError = '';
            let readyContainers = 0;
            let totalContainers = 0;

            (item.status?.initContainerStatuses || []).forEach((container: any, index: number) => {
                if (container?.state?.terminated?.exitCode === 0) {
                    readyInitContainers++;
                } else if (container?.state?.waiting?.reason != null) {
                    initContainerError = `Init (${index}): ${container.state.waiting.reason}`;
                } else if (container?.state?.terminated && container.state.terminated.exitCode !== 0) {
                    initContainerError = `Init (${index}): ${container.state.terminated.reason}`;
                }
                readyInitContainersTotal++;
            });

            (item.status?.containerStatuses || []).forEach((container: any) => {
                if (container?.state && (container.state.terminated?.exitCode === 0 || container.state.running !== undefined)) {
                    readyContainers++;
                }
                totalContainers++;
            });

            let status = '';
            if (item.status?.phase === 'Failed') {
                status = 'Failed';
            } else if (item.status?.phase === 'Pending') {
                if (readyInitContainers < readyInitContainersTotal) {
                    status = initContainerError || `Init: ${readyInitContainers}/${readyInitContainersTotal}`;
                } else {
                    status = 'Pending';
                }
            } else if (readyContainers === totalContainers) {
                status = 'Ready';
            } else {
                status = `Containers: ${readyContainers}/${totalContainers}`;
            }

            const initRestarts = (item.status?.initContainerStatuses || []).reduce(
                (acc: number, curr: any) => acc + (curr.restartCount || 0),
                0
            );
            const containerRestarts = (item.status?.containerStatuses || []).reduce(
                (acc: number, curr: any) => acc + (curr.restartCount || 0),
                0
            );
            const restarts = initRestarts > 0 ? initRestarts : containerRestarts;

            return {
                namespace: item.metadata?.namespace || 'default',
                name: item.metadata?.name || '-',
                primaryOwner: getPrimaryOwner(item),
                ready: `${readyContainers}/${totalContainers}`,
                status,
                restarts: restarts.toString(),
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'podoverview', params: { podname: row.name } });
                },
            },
            { field: 'primaryOwner', header: 'Owner', type: 'owner' },
            { field: 'ready', header: 'Ready' },
            { field: 'status', header: 'Status' },
            { field: 'restarts', header: 'Restarts' },
            { field: 'age', header: 'Age' },
        ],
    },

    deployments: {
        key: 'deployments',
        resourceType: 'deploy',
        label: 'deployments',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No deployment found.',
        loadingMessage: 'Loading deployments. Please wait.',
        mapItem: (item, formatAge) => {
            const containersList = item.spec?.template?.spec?.containers || [];
            const containers = containersList.map((c: any) => c.name).join(', ') || '-';
            const images = containersList.map((c: any) => c.image).join(', ') || '-';
            const selector = item.spec?.selector?.matchLabels
                ? Object.entries(item.spec.selector.matchLabels)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(', ')
                : '-';
            const ready = item.status?.readyReplicas?.toString() || '0';
            const totalReplicas = item.status?.replicas?.toString() || '0';

            return {
                namespace: item.metadata?.namespace || 'default',
                name: item.metadata?.name || '-',
                readyDisplay: `${ready}/${totalReplicas}`,
                upToDate: item.status?.updatedReplicas?.toString() || '0',
                available: item.status?.availableReplicas?.toString() || '0',
                containers,
                images,
                selector,
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'deploymentoverview', params: { depname: row.name } });
                },
            },
            { field: 'readyDisplay', header: 'Ready' },
            { field: 'upToDate', header: 'up to date' },
            { field: 'available', header: 'Available' },
            { field: 'containers', header: 'Containers' },
            { field: 'images', header: 'Images' },
            { field: 'selector', header: 'Selector' },
            { field: 'age', header: 'Age' },
        ],
    },

    replicasets: {
        key: 'replicasets',
        resourceType: 'replicaset',
        label: 'replicasets',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No replicaset found.',
        loadingMessage: 'Loading replicasets. Please wait.',
        mapItem: (item, formatAge) => {
            const containersList = item.spec?.template?.spec?.containers || [];
            const containers = containersList.map((c: any) => c.name).join(', ') || '-';
            const images = containersList.map((c: any) => c.image).join(', ') || '-';
            const selector = item.spec?.selector?.matchLabels
                ? Object.entries(item.spec.selector.matchLabels)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(', ')
                : '-';

            return {
                namespace: item.metadata?.namespace || 'default',
                name: item.metadata?.name || '-',
                desired: item.status?.replicas?.toString() || '0',
                current: item.status?.availableReplicas?.toString() || '0',
                ready: item.status?.readyReplicas?.toString() || '0',
                containers,
                images,
                selector,
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'replsetoverview', params: { rsname: row.name } });
                },
            },
            { field: 'desired', header: 'Desired' },
            { field: 'current', header: 'Current' },
            { field: 'ready', header: 'Ready' },
            { field: 'containers', header: 'Containers' },
            { field: 'images', header: 'Images' },
            { field: 'selector', header: 'Selector' },
            { field: 'age', header: 'Age' },
        ],
    },

    services: {
        key: 'services',
        resourceType: 'service',
        label: 'services',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No svc found.',
        loadingMessage: 'Loading svcs. Please wait.',
        mapItem: (item, formatAge) => {
            const ports =
                (item.spec?.ports || [])
                    .map((p: any) => `${p.port}/${p.protocol || 'TCP'}`)
                    .join(', ') || '-';
            return {
                namespace: item.metadata?.namespace || 'default',
                name: item.metadata?.name || '-',
                primaryOwner: getPrimaryOwner(item),
                type: item.spec?.type || '-',
                clusterIP: item.spec?.clusterIP || '-',
                externalIP: item.spec?.externalIPs?.join(', ') || '-',
                ports,
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'svcoverview', params: { svcname: row.name } });
                },
            },
            { field: 'primaryOwner', header: 'Owner', type: 'owner' },
            { field: 'type', header: 'Type' },
            { field: 'clusterIP', header: 'Cluster IP' },
            { field: 'externalIP', header: 'External IP' },
            { field: 'ports', header: 'Ports' },
            { field: 'age', header: 'Age' },
        ],
    },

    configmaps: {
        key: 'configmaps',
        resourceType: 'configmap',
        label: 'configmaps',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No configmap found.',
        loadingMessage: 'Loading configmap. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '',
            age: formatAge(item.metadata?.creationTimestamp),
            dataCount: item.data ? Object.keys(item.data).length : 0,
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'configmapoverview', params: { cmname: row.name } });
                },
            },
            { field: 'age', header: 'Age' },
            { field: 'dataCount', header: 'Data Count' },
        ],
    },

    secrets: {
        key: 'secrets',
        resourceType: 'secret',
        label: 'secrets',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No secrets found.',
        loadingMessage: 'Loading secrets. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '',
            age: formatAge(item.metadata?.creationTimestamp),
            dataCount: item.data ? Object.keys(item.data).length : 0,
            type: item.type || 'Opaque',
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'secretoverview', params: { secretname: row.name } });
                },
            },
            { field: 'age', header: 'Age' },
            { field: 'dataCount', header: 'Data Count' },
            { field: 'type', header: 'Type' },
        ],
    },

    pvc: {
        key: 'pvc',
        resourceType: 'pvc',
        label: 'PVCs',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No pvc found.',
        loadingMessage: 'Loading pvc. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '-',
            status: item.status?.phase || '-',
            volume: item.spec?.volumeName || 'N/A',
            capacity: item.status?.capacity?.storage || '0',
            accessModes: item.spec?.accessModes?.join(', ') || 'N/A',
            storageClassName: item.spec?.storageClassName || '-',
            volAttributionClass: item.spec?.volumeAttributesClassName || '<unset>',
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            { field: 'name', header: 'Name' },
            { field: 'status', header: 'Status' },
            { field: 'volume', header: 'Volume' },
            { field: 'capacity', header: 'Capacity' },
            { field: 'accessModes', header: 'Access Mode' },
            { field: 'storageClassName', header: 'Storage Class' },
            { field: 'volAttributionClass', header: 'Vol attribution class' },
            { field: 'age', header: 'Age' },
        ],
    },

    ingress: {
        key: 'ingress',
        resourceType: 'ingress',
        label: 'ingresses',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No ingress found.',
        loadingMessage: 'Loading ingress. Please wait.',
        mapItem: (item, formatAge) => {
            const address = (item.status?.loadBalancer?.ingress || [])
                .map((ing: any) => ing.ip)
                .filter(Boolean)
                .join(', ');
            const ports = (item.spec?.rules || [])
                .map((rule: any) => rule.http?.paths?.[0]?.backend?.service?.port?.number)
                .filter((p: any) => p !== undefined)
                .join(', ');
            return {
                namespace: item.metadata?.namespace || 'default',
                name: item.metadata?.name || '-',
                class: item.spec?.ingressClassName ?? '',
                hosts: (item.spec?.rules || []).map((rule: any) => rule.host).filter(Boolean).join(', '),
                address,
                ports,
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) =>
                    router.push({ name: 'ingressoverview', params: { ingressname: row.name } }),
            },
            { field: 'class', header: 'Class' },
            { field: 'hosts', header: 'Hosts' },
            { field: 'address', header: 'Address' },
            { field: 'ports', header: 'Ports' },
            { field: 'age', header: 'Age' },
        ],
    },

    endpoints: {
        key: 'endpoints',
        resourceType: 'endpoints',
        label: 'endpoints',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No endpoints found.',
        loadingMessage: 'Loading endpoints. Please wait.',
        mapItem: (item, formatAge) => {
            const endpointList = item.subsets
                ? item.subsets
                      .map((subset: any, i: number) =>
                          (subset.addresses || [])
                              .map((address: any) => {
                                  const port = subset.ports?.[i]?.port ?? subset.ports?.[0]?.port ?? '';
                                  return port ? `${address.ip}:${port}` : address.ip;
                              })
                              .join(', ')
                      )
                      .join(', ')
                : '<none>';
            return {
                namespace: item.metadata?.namespace || 'default',
                name: item.metadata?.name || '-',
                endpoints: endpointList,
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            { field: 'name', header: 'Name' },
            { field: 'endpoints', header: 'Endpoints' },
            { field: 'age', header: 'Age' },
        ],
    },

    roles: {
        key: 'roles',
        resourceType: 'roles',
        label: 'roles',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No roles found.',
        loadingMessage: 'Loading roles. Please wait.',
        mapItem: (item) => ({
            name: item.metadata?.name || '',
            namespace: item.metadata?.namespace || 'default',
            createdAt: item.metadata?.creationTimestamp || new Date().toISOString(),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'roleoverview', params: { rolename: row.name } });
                },
            },
            { field: 'createdAt', header: 'Created at' },
        ],
    },

    rolebindings: {
        key: 'rolebindings',
        resourceType: 'rolebindings',
        label: 'role bindings',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No role bindings found.',
        loadingMessage: 'Loading role bindings. Please wait.',
        mapItem: (item, formatAge) => {
            const subjects = item.subjects || [];
            const users = subjects
                .filter((sub: any) => sub?.kind === 'User')
                .map((sub: any) => sub.name)
                .join(', ');
            const groups = subjects
                .filter((sub: any) => sub?.kind === 'Group')
                .map((sub: any) => sub.name)
                .join(', ');
            return {
                name: item.metadata?.name || '',
                namespace: item.metadata?.namespace || 'default',
                roleref: {
                    name: item.roleRef?.name || '',
                    kind: item.roleRef?.kind || '',
                },
                users,
                groups,
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'rolebindoverview', params: { rolebindname: row.name } });
                },
            },
            {
                field: 'role',
                header: 'Role',
                type: 'link',
                label: (row) => `${row.roleref.kind}/${row.roleref.name}`,
                onClick: (row, router) => {
                    if (row.roleref.kind.toLowerCase() === 'role') {
                        router.push({ name: 'roleoverview', params: { rolename: row.roleref.name } });
                    }
                },
            },
            { field: 'users', header: 'Users' },
            { field: 'groups', header: 'Groups' },
            { field: 'age', header: 'Age' },
        ],
    },

    serviceaccounts: {
        key: 'serviceaccounts',
        resourceType: 'serviceaccounts',
        label: 'service accounts',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No sa found.',
        loadingMessage: 'Loading sa. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '-',
            secretsCount: item.secrets?.length.toString() ?? '0',
            imagePullSecrets: (item.imagePullSecrets || []).map((s: any) => s.name).join(', '),
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({ name: 'saoverview', params: { saname: row.name } });
                },
            },
            { field: 'secretsCount', header: 'Secret Count' },
            { field: 'imagePullSecrets', header: 'Image Pull Secrets' },
            { field: 'age', header: 'Age' },
        ],
    },

    statefulsets: {
        key: 'statefulsets',
        resourceType: 'statefulsets',
        label: 'statefulsets',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No statefulsets found.',
        loadingMessage: 'Loading statefulsets. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '-',
            ready: `${item.status?.readyReplicas ?? 0}/${item.spec?.replicas ?? 0}`,
            serviceName: item.spec?.serviceName || '-',
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({
                        name: 'genericresourceoverview',
                        params: { kind: 'statefulsets', name: row.name },
                        query: { displayKind: 'StatefulSet' },
                    });
                },
            },
            { field: 'ready', header: 'Ready' },
            { field: 'serviceName', header: 'Service' },
            { field: 'age', header: 'Age' },
        ],
    },

    daemonsets: {
        key: 'daemonsets',
        resourceType: 'daemonsets',
        label: 'daemonsets',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No daemonsets found.',
        loadingMessage: 'Loading daemonsets. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '-',
            desired: String(item.status?.desiredNumberScheduled ?? 0),
            current: String(item.status?.currentNumberScheduled ?? 0),
            ready: String(item.status?.numberReady ?? 0),
            upToDate: String(item.status?.updatedNumberScheduled ?? 0),
            available: String(item.status?.numberAvailable ?? 0),
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({
                        name: 'genericresourceoverview',
                        params: { kind: 'daemonsets', name: row.name },
                        query: { displayKind: 'DaemonSet' },
                    });
                },
            },
            { field: 'desired', header: 'Desired' },
            { field: 'current', header: 'Current' },
            { field: 'ready', header: 'Ready' },
            { field: 'upToDate', header: 'Up-to-Date' },
            { field: 'available', header: 'Available' },
            { field: 'age', header: 'Age' },
        ],
    },

    jobs: {
        key: 'jobs',
        resourceType: 'jobs',
        label: 'jobs',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No jobs found.',
        loadingMessage: 'Loading jobs. Please wait.',
        mapItem: (item, formatAge) => {
            const conditions: Array<{ type: string; status: string }> = item.status?.conditions || [];
            let status = 'Running';
            if (conditions.some((c) => c.type === 'Complete' && c.status === 'True')) {
                status = 'Complete';
            } else if (conditions.some((c) => c.type === 'Failed' && c.status === 'True')) {
                status = 'Failed';
            }
            return {
                namespace: item.metadata?.namespace || 'default',
                name: item.metadata?.name || '-',
                completions: `${item.status?.succeeded ?? 0}/${item.spec?.completions ?? 1}`,
                status,
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({
                        name: 'genericresourceoverview',
                        params: { kind: 'jobs', name: row.name },
                        query: { displayKind: 'Job' },
                    });
                },
            },
            { field: 'completions', header: 'Completions' },
            { field: 'status', header: 'Status' },
            { field: 'age', header: 'Age' },
        ],
    },

    cronjobs: {
        key: 'cronjobs',
        resourceType: 'cronjobs',
        label: 'cronjobs',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No cronjobs found.',
        loadingMessage: 'Loading cronjobs. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '-',
            schedule: item.spec?.schedule || '-',
            suspend: item.spec?.suspend ? 'True' : 'False',
            active: String(item.status?.active?.length ?? 0),
            lastSchedule: item.status?.lastScheduleTime ? formatAge(item.status.lastScheduleTime) : '-',
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({
                        name: 'genericresourceoverview',
                        params: { kind: 'cronjobs', name: row.name },
                        query: { displayKind: 'CronJob' },
                    });
                },
            },
            { field: 'schedule', header: 'Schedule' },
            { field: 'suspend', header: 'Suspend' },
            { field: 'active', header: 'Active' },
            { field: 'lastSchedule', header: 'Last Schedule' },
            { field: 'age', header: 'Age' },
        ],
    },

    hpa: {
        key: 'hpa',
        resourceType: 'hpa',
        label: 'HPAs',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No HPAs found.',
        loadingMessage: 'Loading HPAs. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '-',
            reference: item.spec?.scaleTargetRef
                ? `${item.spec.scaleTargetRef.kind}/${item.spec.scaleTargetRef.name}`
                : '-',
            minMax: `${item.spec?.minReplicas ?? 1} / ${item.spec?.maxReplicas ?? '-'}`,
            replicas: `${item.status?.currentReplicas ?? 0} / ${item.status?.desiredReplicas ?? 0}`,
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({
                        name: 'genericresourceoverview',
                        params: { kind: 'hpa', name: row.name },
                        query: { displayKind: 'HorizontalPodAutoscaler' },
                    });
                },
            },
            { field: 'reference', header: 'Reference' },
            { field: 'minMax', header: 'Min / Max' },
            { field: 'replicas', header: 'Replicas (Cur/Des)' },
            { field: 'age', header: 'Age' },
        ],
    },

    networkpolicies: {
        key: 'networkpolicies',
        resourceType: 'networkpolicies',
        label: 'network policies',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No network policies found.',
        loadingMessage: 'Loading network policies. Please wait.',
        mapItem: (item, formatAge) => {
            const matchLabels = item.spec?.podSelector?.matchLabels;
            const selector = matchLabels
                ? Object.entries(matchLabels)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(', ')
                : '<all pods>';
            return {
                namespace: item.metadata?.namespace || 'default',
                name: item.metadata?.name || '-',
                podSelector: selector,
                policyTypes: (item.spec?.policyTypes || []).join(', ') || '-',
                age: formatAge(item.metadata?.creationTimestamp),
            };
        },
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({
                        name: 'genericresourceoverview',
                        params: { kind: 'networkpolicies', name: row.name },
                        query: { displayKind: 'NetworkPolicy' },
                    });
                },
            },
            { field: 'podSelector', header: 'Pod Selector' },
            { field: 'policyTypes', header: 'Policy Types' },
            { field: 'age', header: 'Age' },
        ],
    },

    pdb: {
        key: 'pdb',
        resourceType: 'pdb',
        label: 'pod disruption budgets',
        namespaced: true,
        rowsPerPage: 5,
        emptyMessage: 'No pod disruption budgets found.',
        loadingMessage: 'Loading PDBs. Please wait.',
        mapItem: (item, formatAge) => ({
            namespace: item.metadata?.namespace || 'default',
            name: item.metadata?.name || '-',
            minAvailable: item.spec?.minAvailable !== undefined ? String(item.spec.minAvailable) : '-',
            maxUnavailable: item.spec?.maxUnavailable !== undefined ? String(item.spec.maxUnavailable) : '-',
            allowedDisruptions: String(item.status?.disruptionsAllowed ?? 0),
            age: formatAge(item.metadata?.creationTimestamp),
        }),
        columns: [
            {
                field: 'name',
                header: 'Name',
                type: 'link',
                onClick: (row, router) => {
                    ensureNamespaceForRow(row.namespace);
                    router.push({
                        name: 'genericresourceoverview',
                        params: { kind: 'pdb', name: row.name },
                        query: { displayKind: 'PodDisruptionBudget' },
                    });
                },
            },
            { field: 'minAvailable', header: 'Min Available' },
            { field: 'maxUnavailable', header: 'Max Unavailable' },
            { field: 'allowedDisruptions', header: 'Allowed Disruptions' },
            { field: 'age', header: 'Age' },
        ],
    },
};

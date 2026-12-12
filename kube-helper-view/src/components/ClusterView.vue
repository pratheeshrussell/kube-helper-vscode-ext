<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Breadcrumb from 'primevue/breadcrumb';
import type { MenuItem } from 'primevue/menuitem';
import { globalStore } from '../store/store';

interface RouteBreadcrumbItem extends MenuItem {
    label: string;
    navigateTo: string;
    params?: Record<string, string>;
    query?: Record<string, string>;
    badge?: string;
    copyValue?: string;
    isCurrent?: boolean;
}

interface ResourceMeta {
    param?: string;
    category: string;
    tab: string;
    badge: string;
}

const NAMESPACED_DETAIL_META: Record<string, ResourceMeta> = {
    podoverview: { param: 'podname', category: 'Pods', tab: 'pods', badge: 'Pod' },
    svcoverview: { param: 'svcname', category: 'Services', tab: 'svcs', badge: 'Service' },
    configmapoverview: { param: 'cmname', category: 'ConfigMaps', tab: 'confmaps', badge: 'ConfigMap' },
    secretoverview: { param: 'secretname', category: 'Secrets', tab: 'secrets', badge: 'Secret' },
    ingressoverview: { param: 'ingressname', category: 'Ingress', tab: 'ingress', badge: 'Ingress' },
    roleoverview: { param: 'rolename', category: 'Roles', tab: 'roles', badge: 'Role' },
    rolebindoverview: { param: 'rolebindname', category: 'Role Bindings', tab: 'rolebinding', badge: 'RoleBinding' },
    saoverview: { param: 'saname', category: 'Service Accounts', tab: 'sa', badge: 'ServiceAccount' },
    replsetoverview: { param: 'rsname', category: 'ReplicaSets', tab: 'replicasets', badge: 'ReplicaSet' },
    deploymentoverview: { param: 'depname', category: 'Deployments', tab: 'deployments', badge: 'Deployment' },
};

const CLUSTER_DETAIL_META: Record<string, ResourceMeta> = {
    nodeoverview: { param: 'nodename', category: 'Nodes', tab: 'nodes', badge: 'Node' },
    clusterRoleoverview: { param: 'crname', category: 'Cluster Roles', tab: 'cr', badge: 'ClusterRole' },
    clusterRoleBindoverview: { param: 'crbname', category: 'Cluster Role Bindings', tab: 'crb', badge: 'ClusterRoleBinding' },
};

const GENERIC_KIND_META: Record<string, Omit<ResourceMeta, 'param'>> = {
    statefulsets: { category: 'StatefulSets', tab: 'statefulsets', badge: 'StatefulSet' },
    daemonsets: { category: 'DaemonSets', tab: 'daemonsets', badge: 'DaemonSet' },
    jobs: { category: 'Jobs', tab: 'jobs', badge: 'Job' },
    cronjobs: { category: 'CronJobs', tab: 'cronjobs', badge: 'CronJob' },
    hpa: { category: 'HPAs', tab: 'hpa', badge: 'HPA' },
    networkpolicies: { category: 'Network Policies', tab: 'netpol', badge: 'NetworkPolicy' },
    pdb: { category: 'PDBs', tab: 'pdb', badge: 'PDB' },
};

const route = useRoute();
const router = useRouter();

const canGoBack = ref(Boolean(router.options.history.state.back));
let removeAfterEach: (() => void) | null = null;

const copied = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | null = null;

onMounted(() => {
    if (!globalStore.context) {
        const curcontext = document.body.getAttribute('data-context-name');
        if (curcontext) {
            globalStore.setContext(curcontext);
        }
    }
    canGoBack.value = Boolean(router.options.history.state.back);
    removeAfterEach = router.afterEach(() => {
        canGoBack.value = Boolean(router.options.history.state.back);
    });
});

onUnmounted(() => {
    if (removeAfterEach) {
        removeAfterEach();
        removeAfterEach = null;
    }
    if (copyTimer) {
        clearTimeout(copyTimer);
        copyTimer = null;
    }
});

const goBack = () => {
    if (canGoBack.value) {
        router.back();
    }
};

const copyText = async (value?: string) => {
    if (!value) {
        return;
    }
    try {
        await navigator.clipboard.writeText(value);
        copied.value = true;
        if (copyTimer) {
            clearTimeout(copyTimer);
        }
        copyTimer = setTimeout(() => {
            copied.value = false;
            copyTimer = null;
        }, 1500);
    } catch {
        // Ignore clipboard errors in restricted webview contexts
    }
};

const navigateToItem = (item: RouteBreadcrumbItem) => {
    if (!item?.navigateTo || item.isCurrent) {
        return;
    }
    if (item.navigateTo === 'clusteroverview' || item.navigateTo === 'argocdoverview') {
        globalStore.setNamespace(null);
    }
    const target = {
        name: item.navigateTo,
        params: item.params || {},
        query: item.query || {},
    };
    if (router.resolve(target).fullPath !== route.fullPath) {
        router.push(target);
    }
};

const breadcrumbItems = computed<RouteBreadcrumbItem[]>(() => {
    const routeName = typeof route.name === 'string' ? route.name : '';
    const ns = globalStore.namespace;
    const contextLabel = globalStore.context || 'Cluster';

    const items: RouteBreadcrumbItem[] = [
        {
            label: contextLabel,
            icon: 'pi pi-server',
            navigateTo: 'clusteroverview',
            copyValue: globalStore.context || undefined,
        },
    ];

    const pushItem = (item: RouteBreadcrumbItem) => {
        items.push(item);
    };

    const pushNamespacesCrumb = () => {
        pushItem({
            label: 'Namespaces',
            navigateTo: 'clusteroverview',
            query: { tab: 'ns' },
        });
    };

    const finalize = () => {
        if (items.length > 0) {
            items[items.length - 1].isCurrent = true;
        }
        return items;
    };

    if (!routeName || routeName === 'clusteroverview') {
        return finalize();
    }

    if (routeName === 'namespaceoverview') {
        const nsParam = typeof route.params.namespace === 'string' ? route.params.namespace : ns;
        if (nsParam) {
            pushNamespacesCrumb();
            pushItem({
                label: nsParam,
                navigateTo: 'namespaceoverview',
                params: { namespace: nsParam },
                copyValue: nsParam,
            });
        }
        return finalize();
    }

    if (routeName in NAMESPACED_DETAIL_META) {
        const meta = NAMESPACED_DETAIL_META[routeName];
        if (ns) {
            pushNamespacesCrumb();
            pushItem({
                label: ns,
                navigateTo: 'namespaceoverview',
                params: { namespace: ns },
            });
            pushItem({
                label: meta.category,
                navigateTo: 'namespaceoverview',
                params: { namespace: ns },
                query: { tab: meta.tab },
            });
        } else if (routeName === 'podoverview') {
            pushItem({
                label: 'Pods',
                navigateTo: 'clusteroverview',
                query: { tab: 'pods' },
            });
        }
        const paramKey = meta.param!;
        const paramVal = route.params[paramKey];
        if (typeof paramVal === 'string') {
            pushItem({
                label: paramVal,
                badge: meta.badge,
                navigateTo: routeName,
                params: { [paramKey]: paramVal },
                copyValue: paramVal,
            });
        }
        return finalize();
    }

    if (routeName === 'containeroverview') {
        if (ns) {
            pushNamespacesCrumb();
            pushItem({
                label: ns,
                navigateTo: 'namespaceoverview',
                params: { namespace: ns },
            });
            pushItem({
                label: 'Pods',
                navigateTo: 'namespaceoverview',
                params: { namespace: ns },
                query: { tab: 'pods' },
            });
        } else {
            pushItem({
                label: 'Pods',
                navigateTo: 'clusteroverview',
                query: { tab: 'pods' },
            });
        }
        const podname = route.params.podname;
        const container = route.params.container;
        if (typeof podname === 'string') {
            pushItem({
                label: podname,
                navigateTo: 'podoverview',
                params: { podname },
            });
        }
        if (typeof podname === 'string' && typeof container === 'string') {
            pushItem({
                label: container,
                badge: 'Container',
                navigateTo: 'containeroverview',
                params: { podname, container },
                copyValue: container,
            });
        }
        return finalize();
    }

    if (routeName in CLUSTER_DETAIL_META) {
        const meta = CLUSTER_DETAIL_META[routeName];
        pushItem({
            label: meta.category,
            navigateTo: 'clusteroverview',
            query: { tab: meta.tab },
        });
        const paramKey = meta.param!;
        const paramVal = route.params[paramKey];
        if (typeof paramVal === 'string') {
            pushItem({
                label: paramVal,
                badge: meta.badge,
                navigateTo: routeName,
                params: { [paramKey]: paramVal },
                copyValue: paramVal,
            });
        }
        return finalize();
    }

    if (routeName === 'genericresourceoverview') {
        const isNamespaced = route.query.namespaced !== 'false';
        const displayKind = typeof route.query.displayKind === 'string' ? route.query.displayKind : '';
        const kind = typeof route.params.kind === 'string' ? route.params.kind : '';
        const name = typeof route.params.name === 'string' ? route.params.name : '';
        const meta = GENERIC_KIND_META[kind];
        const categoryLabel = meta?.category || displayKind || kind;

        if (isNamespaced && ns) {
            pushNamespacesCrumb();
            pushItem({
                label: ns,
                navigateTo: 'namespaceoverview',
                params: { namespace: ns },
            });
            if (categoryLabel) {
                pushItem({
                    label: categoryLabel,
                    navigateTo: 'namespaceoverview',
                    params: { namespace: ns },
                    query: { tab: meta?.tab || 'crds' },
                });
            }
        } else if (categoryLabel) {
            pushItem({
                label: categoryLabel,
                navigateTo: 'clusteroverview',
                query: { tab: meta?.tab || 'crds' },
            });
        }

        if (kind && name) {
            pushItem({
                label: name,
                badge: meta?.badge || displayKind || kind,
                navigateTo: 'genericresourceoverview',
                params: { kind, name },
                copyValue: name,
            });
        }
        return finalize();
    }

    if (routeName === 'argocdoverview') {
        pushItem({
            label: 'ArgoCD',
            navigateTo: 'argocdoverview',
        });
        return finalize();
    }

    if (routeName === 'argoappoverview') {
        pushItem({
            label: 'ArgoCD',
            navigateTo: 'argocdoverview',
        });
        pushItem({
            label: 'Applications',
            navigateTo: 'argocdoverview',
            query: { tab: 'apps' },
        });
        const appname = route.params.appname;
        if (typeof appname === 'string') {
            pushItem({
                label: appname,
                badge: 'App',
                navigateTo: 'argoappoverview',
                params: { appname },
                copyValue: appname,
            });
        }
        return finalize();
    }

    if (routeName === 'argoprojectoverview') {
        pushItem({
            label: 'ArgoCD',
            navigateTo: 'argocdoverview',
        });
        pushItem({
            label: 'Projects',
            navigateTo: 'argocdoverview',
            query: { tab: 'projects' },
        });
        const projectname = route.params.projectname;
        if (typeof projectname === 'string') {
            pushItem({
                label: projectname,
                badge: 'Project',
                navigateTo: 'argoprojectoverview',
                params: { projectname },
                copyValue: projectname,
            });
        }
        return finalize();
    }

    return finalize();
});
</script>

<template>
    <div class="kube-breadcrumb-bar">
        <button
            type="button"
            class="breadcrumb-back-btn"
            :disabled="!canGoBack"
            title="Back"
            aria-label="Go back"
            @click="goBack"
        >
            <i class="pi pi-arrow-left" />
        </button>

        <Breadcrumb :model="breadcrumbItems" class="kube-breadcrumb">
            <template #item="{ item }">
                <button
                    v-if="!item.isCurrent"
                    type="button"
                    class="breadcrumb-link"
                    :title="String(item.label)"
                    @click="navigateToItem(item as RouteBreadcrumbItem)"
                >
                    <i v-if="item.icon" :class="['breadcrumb-icon', item.icon]" />
                    <span class="breadcrumb-label">{{ item.label }}</span>
                </button>
                <span
                    v-else
                    class="breadcrumb-current"
                    aria-current="page"
                >
                    <i v-if="item.icon" :class="['breadcrumb-icon', item.icon]" />
                    <span v-if="item.badge" class="breadcrumb-badge">{{ item.badge }}</span>
                    <span class="breadcrumb-label-current" :title="String(item.label)">{{ item.label }}</span>
                    <button
                        v-if="item.copyValue"
                        type="button"
                        class="breadcrumb-copy-btn"
                        :title="copied ? 'Copied!' : `Copy ${item.copyValue}`"
                        :aria-label="`Copy ${item.copyValue}`"
                        @click.stop="copyText(item.copyValue)"
                    >
                        <i :class="copied ? 'pi pi-check is-copied' : 'pi pi-copy'" />
                    </button>
                </span>
            </template>
        </Breadcrumb>
    </div>
    <RouterView />
</template>

<style scoped>
.kube-breadcrumb-bar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    margin-bottom: 0.5rem;
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif);
    background: var(--vscode-editor-background, var(--p-content-background, transparent));
    border-bottom: 1px solid var(--vscode-panel-border, var(--p-content-border-color, rgba(128, 128, 128, 0.25)));
    --p-breadcrumb-background: transparent;
    --p-breadcrumb-padding: 0;
}

.kube-breadcrumb,
:deep(.kube-breadcrumb.p-breadcrumb) {
    flex: 1 1 0%;
    min-width: 0;
    background: transparent;
    padding: 0;
    border: none;
}

:deep(.kube-breadcrumb .p-breadcrumb-list) {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    overflow: hidden;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
}

.breadcrumb-back-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 0.25rem;
    font-size: 0.75rem;
    color: var(--vscode-descriptionForeground, var(--p-text-muted-color));
    background: transparent;
    border: none;
    cursor: pointer;
    transition: color 0.15s ease, background-color 0.15s ease;
}

.breadcrumb-back-btn:hover:not(:disabled) {
    color: var(--p-primary-color);
    background: var(--p-content-hover-background, rgba(128, 128, 128, 0.15));
}

.breadcrumb-back-btn:disabled {
    opacity: 0.35;
    cursor: default;
}

.breadcrumb-link,
.breadcrumb-current {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    min-width: 0;
    font-family: inherit;
    font-size: 0.875rem;
    line-height: 1.25rem;
}

.breadcrumb-link {
    color: var(--vscode-descriptionForeground, var(--p-text-muted-color));
    background: transparent;
    border: none;
    padding: 0.125rem 0.25rem;
    border-radius: 0.25rem;
    cursor: pointer;
    transition: color 0.15s ease;
}

.breadcrumb-link:hover {
    color: var(--p-primary-color);
    text-decoration: underline;
}

.breadcrumb-current {
    font-weight: 600;
    color: var(--vscode-editor-foreground, var(--p-text-color));
    padding: 0.125rem 0.25rem;
}

.breadcrumb-icon {
    font-size: 0.75rem;
    flex-shrink: 0;
}

.breadcrumb-label,
.breadcrumb-label-current {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.breadcrumb-label {
    max-width: 180px;
}

.breadcrumb-label-current {
    max-width: 280px;
}

.breadcrumb-badge {
    font-family: inherit;
    font-size: 0.6875rem;
    font-weight: 600;
    line-height: 1;
    padding: 0.1875rem 0.375rem;
    border-radius: 0.25rem;
    background: var(--p-content-hover-background, rgba(128, 128, 128, 0.15));
    color: var(--p-primary-color);
    border: 1px solid var(--p-content-border-color, rgba(128, 128, 128, 0.3));
    flex-shrink: 0;
}

.breadcrumb-copy-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    padding: 0.1875rem;
    border-radius: 0.25rem;
    font-size: 0.75rem;
    color: var(--vscode-descriptionForeground, var(--p-text-muted-color));
    background: transparent;
    border: none;
    cursor: pointer;
    opacity: 0.7;
    transition: opacity 0.15s ease, color 0.15s ease;
}

.breadcrumb-copy-btn:hover {
    opacity: 1;
    color: var(--p-primary-color);
}

.is-copied {
    color: #22c55e;
}
</style>

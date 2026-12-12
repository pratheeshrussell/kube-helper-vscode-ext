<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Breadcrumb from 'primevue/breadcrumb';
import type { MenuItem, MenuItemCommandEvent } from 'primevue/menuitem';
import { globalStore } from '../store/store';

interface RouteBreadcrumbItem extends MenuItem {
    navigateTo: string;
    params?: Record<string, string>;
}

const route = useRoute();
const router = useRouter();

const navigateFromBreadcrumb = (e: MenuItemCommandEvent) => {
    const item = e.item as RouteBreadcrumbItem;
    if (!item?.navigateTo) {
        return;
    }
    if (item.navigateTo === 'clusteroverview' || item.navigateTo === 'argocdoverview') {
        globalStore.setNamespace(null);
    }
    if (item.navigateTo !== route.name) {
        router.push({ name: item.navigateTo, params: item.params || {} });
    }
};

const home = ref<RouteBreadcrumbItem>({
    icon: 'pi pi-home',
    command: navigateFromBreadcrumb,
    navigateTo: 'clusteroverview',
    params: {}
});

const NAMESPACED_DETAIL_PARAM: Record<string, string> = {
    podoverview: 'podname',
    svcoverview: 'svcname',
    configmapoverview: 'cmname',
    secretoverview: 'secretname',
    ingressoverview: 'ingressname',
    roleoverview: 'rolename',
    rolebindoverview: 'rolebindname',
    saoverview: 'saname',
    replsetoverview: 'rsname',
    deploymentoverview: 'depname',
};

const CLUSTER_DETAIL_PARAM: Record<string, string> = {
    nodeoverview: 'nodename',
    clusterRoleoverview: 'crname',
    clusterRoleBindoverview: 'crbname',
};

const breadcrumbMenuitems = computed<RouteBreadcrumbItem[]>(() => {
    const routeName = typeof route.name === 'string' ? route.name : '';
    const items: RouteBreadcrumbItem[] = [];
    const ns = globalStore.namespace;

    const makeItem = (
        label: string,
        navigateTo: string,
        params: Record<string, string> = {}
    ): RouteBreadcrumbItem => ({
        label,
        navigateTo,
        params,
        command: navigateFromBreadcrumb,
    });

    if (!routeName || routeName === 'clusteroverview') {
        return items;
    }

    if (routeName === 'namespaceoverview') {
        const nsParam = typeof route.params.namespace === 'string' ? route.params.namespace : ns;
        if (nsParam) {
            items.push(makeItem(nsParam, 'namespaceoverview', { namespace: nsParam }));
        }
        return items;
    }

    if (routeName in NAMESPACED_DETAIL_PARAM) {
        if (ns) {
            items.push(makeItem(ns, 'namespaceoverview', { namespace: ns }));
        }
        const paramKey = NAMESPACED_DETAIL_PARAM[routeName];
        const paramVal = route.params[paramKey];
        if (typeof paramVal === 'string') {
            items.push(makeItem(paramVal, routeName, { [paramKey]: paramVal }));
        }
        return items;
    }

    if (routeName === 'containeroverview') {
        if (ns) {
            items.push(makeItem(ns, 'namespaceoverview', { namespace: ns }));
        }
        const podname = route.params.podname;
        const container = route.params.container;
        if (typeof podname === 'string') {
            items.push(makeItem(podname, 'podoverview', { podname }));
        }
        if (typeof podname === 'string' && typeof container === 'string') {
            items.push(makeItem(container, 'containeroverview', { podname, container }));
        }
        return items;
    }

    if (routeName in CLUSTER_DETAIL_PARAM) {
        const paramKey = CLUSTER_DETAIL_PARAM[routeName];
        const paramVal = route.params[paramKey];
        if (typeof paramVal === 'string') {
            items.push(makeItem(paramVal, routeName, { [paramKey]: paramVal }));
        }
        return items;
    }

    if (routeName === 'genericresourceoverview') {
        const isNamespaced = route.query.namespaced !== 'false';
        if (isNamespaced && ns) {
            items.push(makeItem(ns, 'namespaceoverview', { namespace: ns }));
        }
        const kind = route.params.kind;
        const name = route.params.name;
        if (typeof kind === 'string' && typeof name === 'string') {
            items.push(makeItem(name, 'genericresourceoverview', { kind, name }));
        }
        return items;
    }

    if (routeName === 'argocdoverview') {
        items.push(makeItem('ArgoCD', 'argocdoverview'));
        return items;
    }

    if (routeName === 'argoappoverview') {
        items.push(makeItem('ArgoCD', 'argocdoverview'));
        const appname = route.params.appname;
        if (typeof appname === 'string') {
            items.push(makeItem(appname, 'argoappoverview', { appname }));
        }
        return items;
    }

    if (routeName === 'argoprojectoverview') {
        items.push(makeItem('ArgoCD', 'argocdoverview'));
        const projectname = route.params.projectname;
        if (typeof projectname === 'string') {
            items.push(makeItem(projectname, 'argoprojectoverview', { projectname }));
        }
        return items;
    }

    return items;
});

const showBreadcrumb = computed(() => breadcrumbMenuitems.value.length > 0);
</script>

<template>
    <div class="flex justify-center" v-if="showBreadcrumb">
        <Breadcrumb :home="home" :model="breadcrumbMenuitems" />
    </div>
    <RouterView />
</template>

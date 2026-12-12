import { ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { rpcCall } from '@src/services/rpcClient';
import { globalStore } from '@src/store/store';

const rbacCache = new Map<string, boolean>();

export function useRbacCheck(
    verb: MaybeRefOrGetter<string>,
    resource: MaybeRefOrGetter<string>,
    namespaced: MaybeRefOrGetter<boolean> = true
) {
    const allowed = ref(true);
    const checking = ref(false);

    const check = async () => {
        const v = toValue(verb);
        const r = toValue(resource);
        const ns = toValue(namespaced) ? (globalStore.namespace ?? undefined) : undefined;
        const ctx = globalStore.context ?? undefined;
        if (!v || !r) {
            allowed.value = true;
            return;
        }

        const cacheKey = `${ctx || ''}|${ns || ''}|${v}|${r}`;
        if (rbacCache.has(cacheKey)) {
            allowed.value = rbacCache.get(cacheKey)!;
            return;
        }

        checking.value = true;
        try {
            const res = await rpcCall('kube.canI', {
                verb: v,
                resource: r,
                namespace: ns,
                context: ctx,
            });
            rbacCache.set(cacheKey, res);
            allowed.value = res;
        } catch (_err) {
            allowed.value = true;
        } finally {
            checking.value = false;
        }
    };

    watch(
        () => [toValue(verb), toValue(resource), toValue(namespaced), globalStore.namespace, globalStore.context],
        () => {
            void check();
        },
        { immediate: true }
    );

    return {
        allowed,
        checking,
    };
}

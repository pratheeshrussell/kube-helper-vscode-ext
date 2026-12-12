import { reactive } from 'vue';

export type Tstore = {
    context: string | null;
    namespace: string | null;
    setContext: (context: string | null) => void;
    setNamespace: (namespace: string | null) => void;
};

export const globalStore = reactive<Tstore>({
    context: null,
    namespace: null,
    setContext(context: string | null) {
        this.context = context;
    },
    setNamespace(namespace: string | null) {
        this.namespace = namespace;
    }
});

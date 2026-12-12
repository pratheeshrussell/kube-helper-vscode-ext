import { onUnmounted } from 'vue';
import type {
    PushEvent,
    PushEventMap,
    PushEventType,
    RpcMethod,
    RpcRequest,
    RpcRequestMap,
    RpcResponse,
    RpcResponseMap,
} from '@common/rpcTypes';

interface PendingRequest {
    resolve: (value: any) => void;
    reject: (reason?: any) => void;
    timeoutId: ReturnType<typeof setTimeout>;
}

const DEFAULT_RPC_TIMEOUT_MS = 60_000;
let requestCounter = 0;

const pendingRequests = new Map<string, PendingRequest>();
const pushListeners = new Map<PushEventType, Set<(data: any) => void>>();

function nextRequestId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    requestCounter += 1;
    return `rpc-${Date.now()}-${requestCounter}`;
}

window.addEventListener('message', (event: MessageEvent) => {
    const msg = event.data as RpcResponse | PushEvent | undefined;
    if (!msg || typeof msg !== 'object') {
        return;
    }

    if (msg.kind === 'rpc-response') {
        const pending = pendingRequests.get(msg.id);
        if (!pending) {
            return;
        }
        pendingRequests.delete(msg.id);
        clearTimeout(pending.timeoutId);
        if (msg.ok) {
            pending.resolve(msg.data);
        } else {
            pending.reject(new Error(msg.error || 'RPC request failed'));
        }
        return;
    }

    if (msg.kind === 'push-event') {
        const listeners = pushListeners.get(msg.event);
        if (listeners) {
            listeners.forEach((handler) => {
                try {
                    handler(msg.data);
                } catch (err) {
                    console.error(`[rpcClient] Error in push listener for "${msg.event}":`, err);
                }
            });
        }
    }
});

type VoidRpcMethod = {
    [K in RpcMethod]: RpcRequestMap[K] extends void ? K : never;
}[RpcMethod];

type NonVoidRpcMethod = Exclude<RpcMethod, VoidRpcMethod>;

export function rpcCall<M extends VoidRpcMethod>(method: M): Promise<RpcResponseMap[M]>;
export function rpcCall<M extends RpcMethod>(
    method: M,
    params: RpcRequestMap[M]
): Promise<RpcResponseMap[M]>;
export function rpcCall<M extends NonVoidRpcMethod | VoidRpcMethod>(
    method: M,
    params?: RpcRequestMap[M]
): Promise<RpcResponseMap[M]> {
    if (!tsvscode) {
        return Promise.reject(new Error('VS Code webview API is unavailable'));
    }

    const id = nextRequestId();
    const request: RpcRequest<M> = {
        kind: 'rpc-request',
        id,
        method,
        params: params as RpcRequestMap[M],
    };

    return new Promise<RpcResponseMap[M]>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
            if (pendingRequests.has(id)) {
                pendingRequests.delete(id);
                reject(new Error(`RPC request "${String(method)}" timed out`));
            }
        }, DEFAULT_RPC_TIMEOUT_MS);

        pendingRequests.set(id, { resolve, reject, timeoutId });
        tsvscode.postMessage(request);
    });
}

export function onPushEvent<E extends PushEventType>(
    event: E,
    handler: (data: PushEventMap[E]) => void
): () => void {
    let listeners = pushListeners.get(event);
    if (!listeners) {
        listeners = new Set();
        pushListeners.set(event, listeners);
    }
    listeners.add(handler);

    return () => {
        listeners?.delete(handler);
    };
}

export function usePushEvent<E extends PushEventType>(
    event: E,
    handler: (data: PushEventMap[E]) => void
): void {
    const unsubscribe = onPushEvent(event, handler);
    onUnmounted(() => {
        unsubscribe();
    });
}

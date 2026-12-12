export interface K8sOwnerReference {
    kind: string;
    name: string;
    uid?: string;
    controller?: boolean;
}

export interface K8sObjectMeta {
    name: string;
    namespace?: string;
    uid?: string;
    creationTimestamp?: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
    ownerReferences?: K8sOwnerReference[];
}

export interface K8sCondition {
    type: string;
    status: string;
    reason?: string;
    message?: string;
    lastTransitionTime?: string;
}

export interface K8sResource {
    apiVersion?: string;
    kind?: string;
    metadata?: K8sObjectMeta;
    spec?: any;
    status?: any;
    data?: Record<string, string>;
    [key: string]: any;
}

export interface K8sList<T = K8sResource> {
    apiVersion?: string;
    kind?: string;
    items: T[];
}

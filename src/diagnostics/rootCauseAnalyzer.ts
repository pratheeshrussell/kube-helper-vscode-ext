import {
    DiagnosticFinding,
    DiagnosticReport,
    DiagnosticSeverity,
} from '../../common/rpcTypes';
import { redactText, sanitizeResourceForPrompt } from './secretRedactor';

export interface DiagnoseInput {
    resourceType: string;
    name: string;
    displayKind: string;
    namespace?: string;
    context?: string;
    resource?: any;
    describe?: string;
    events?: any[];
    logs?: string;
    previousLogs?: string;
    related?: {
        endpoints?: any;
        matchingPods?: any[];
    };
}

export interface DiagnosticAnalysisOutput {
    report: DiagnosticReport;
    markdown: string;
}

const SEVERITY_ORDER: Record<DiagnosticSeverity, number> = {
    critical: 0,
    warning: 1,
    info: 2,
    healthy: 3,
};

const ERROR_LINE_RE =
    /\b(error|err|exception|traceback|fatal|panic|oom|killed|refused|denied|unauthorized|forbidden|timeout|timed out|failed|crash|not found)\b/i;

function buildScopeFlags(namespace?: string, context?: string): string {
    const parts: string[] = [];
    if (namespace) {
        parts.push(`-n ${namespace}`);
    }
    if (context) {
        parts.push(`--context ${context}`);
    }
    return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

function tailLines(text: string | undefined, maxLines: number): string[] {
    if (!text) {
        return [];
    }
    const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
    return lines.slice(-maxLines);
}

function extractNotableLogLines(text: string | undefined, maxLines = 6): string[] {
    if (!text) {
        return [];
    }
    const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
    const matching = lines.filter((line) => ERROR_LINE_RE.test(line));
    const chosen = matching.length > 0 ? matching.slice(-maxLines) : lines.slice(-maxLines);
    return chosen.map((line) => (line.length > 220 ? `${line.slice(0, 217)}...` : line));
}

function getWarningEvents(events: any[]): any[] {
    return events.filter((ev) => ev?.type === 'Warning');
}

function summarizeEvents(events: any[], maxCount: number): string[] {
    return events.slice(-maxCount).map((ev) => {
        const count = typeof ev?.count === 'number' && ev.count > 1 ? ` (x${ev.count})` : '';
        return `[${ev?.type || 'Normal'}] ${ev?.reason || '-'}${count}: ${ev?.message || '-'}`;
    });
}

function classifyImagePullError(message: string): string {
    const lower = message.toLowerCase();
    if (lower.includes('unauthorized') || lower.includes('401') || lower.includes('403') || lower.includes('pull access denied') || lower.includes('authentication required')) {
        return 'Registry authentication failed — verify `imagePullSecrets` and registry credentials.';
    }
    if (lower.includes('not found') || lower.includes('manifest unknown') || lower.includes('does not exist')) {
        return 'Image or tag was not found in the registry — verify the image repository name and tag.';
    }
    if (lower.includes('timeout') || lower.includes('i/o timeout') || lower.includes('no such host') || lower.includes('dns')) {
        return 'Node could not reach the container registry — check DNS, egress firewall, or proxy settings.';
    }
    return 'Verify the image name/tag, registry reachability, and `imagePullSecrets`.';
}

function classifySchedulingError(message: string): string[] {
    const lower = message.toLowerCase();
    const hints: string[] = [];
    if (lower.includes('insufficient cpu') || lower.includes('insufficient memory')) {
        hints.push('Lower container resource requests or add/scale cluster nodes with more capacity.');
    }
    if (lower.includes('taint')) {
        hints.push('Add matching `tolerations` to the pod spec or check node taints.');
    }
    if (lower.includes('nodeselector') || lower.includes('affinity')) {
        hints.push('Verify `nodeSelector`, `nodeAffinity`, or `podAntiAffinity` rules match available nodes.');
    }
    if (lower.includes('persistentvolumeclaim')) {
        hints.push('Inspect the referenced PersistentVolumeClaim — it may be missing or still Pending.');
    }
    if (hints.length === 0) {
        hints.push('Inspect node capacity, taints, selectors, and attached PVCs.');
    }
    return hints;
}

function analyzePod(
    pod: any,
    events: any[],
    redactedLogs: string | undefined,
    redactedPrevLogs: string | undefined,
    scope: string,
    podName: string
): { findings: DiagnosticFinding[]; matchedReasons: Set<string> } {
    const findings: DiagnosticFinding[] = [];
    const matchedReasons = new Set<string>();
    const warningEvents = getWarningEvents(events);

    const specContainers: any[] = Array.isArray(pod?.spec?.containers) ? pod.spec.containers : [];
    const containerSpecMap = new Map<string, any>();
    for (const c of specContainers) {
        if (c?.name) {
            containerSpecMap.set(c.name, c);
        }
    }

    const initStatuses: any[] = Array.isArray(pod?.status?.initContainerStatuses)
        ? pod.status.initContainerStatuses
        : [];
    const containerStatuses: any[] = Array.isArray(pod?.status?.containerStatuses)
        ? pod.status.containerStatuses
        : [];

    const oomContainers = new Set<string>();
    const crashLoopContainers = new Set<string>();

    // Init container checks
    for (const cs of initStatuses) {
        const waiting = cs?.state?.waiting;
        const terminated = cs?.state?.terminated;
        if (waiting && waiting.reason && waiting.reason !== 'PodInitializing') {
            findings.push({
                code: 'INIT_CONTAINER_BLOCKED',
                severity: 'critical',
                title: `Init container "${cs.name}" blocked (${waiting.reason})`,
                summary: 'An init container has not completed, preventing application containers from starting.',
                evidence: [waiting.message || `Waiting reason: ${waiting.reason}`],
                suggestions: [
                    'Inspect init container logs and events to resolve the blocking dependency.',
                ],
                suggestedCommands: [`kubectl logs ${podName} -c ${cs.name}${scope}`],
            });
        } else if (terminated && terminated.exitCode !== 0) {
            findings.push({
                code: 'INIT_CONTAINER_BLOCKED',
                severity: 'critical',
                title: `Init container "${cs.name}" failed (exit ${terminated.exitCode})`,
                summary: 'An init container exited with a non-zero status, blocking main containers.',
                evidence: [
                    `Reason: ${terminated.reason || 'Error'}, Exit Code: ${terminated.exitCode}`,
                    ...(terminated.message ? [terminated.message] : []),
                ],
                suggestions: ['Check init container logs and verify prerequisites (DB, migrations, DNS, volumes).'],
                suggestedCommands: [`kubectl logs ${podName} -c ${cs.name} --previous${scope}`],
            });
        }
    }

    // Container statuses
    for (const cs of containerStatuses) {
        const name: string = cs?.name || 'container';
        const cSpec = containerSpecMap.get(name);
        const memLimit: string | undefined = cSpec?.resources?.limits?.memory;
        const waiting = cs?.state?.waiting;
        const terminated = cs?.state?.terminated;
        const lastTerminated = cs?.lastState?.terminated;
        const restartCount = typeof cs?.restartCount === 'number' ? cs.restartCount : 0;

        // OOMKilled (current or previous termination)
        const isOomCurrent =
            terminated?.reason === 'OOMKilled' || terminated?.exitCode === 137;
        const isOomLast =
            lastTerminated?.reason === 'OOMKilled' || lastTerminated?.exitCode === 137;
        if (isOomCurrent || isOomLast) {
            oomContainers.add(name);
            const term = isOomCurrent ? terminated : lastTerminated;
            const evidence = [
                `Container "${name}" terminated with reason ${term?.reason || 'exit 137'} (exit code ${term?.exitCode ?? 137}).`,
                memLimit
                    ? `Configured memory limit: ${memLimit}.`
                    : 'No container memory limit is configured (likely killed by node-level memory pressure).',
            ];
            if (restartCount > 0) {
                evidence.push(`Restart count: ${restartCount}.`);
            }
            findings.push({
                code: 'OOM_KILLED',
                severity: 'critical',
                title: `Out of Memory (OOMKilled) in "${name}"`,
                summary: memLimit
                    ? `Container "${name}" exceeded its ${memLimit} memory limit and was killed by the kernel.`
                    : `Container "${name}" was terminated by the OOM killer (exit code 137).`,
                evidence,
                suggestions: [
                    memLimit
                        ? `Increase resources.limits.memory above ${memLimit} or profile memory usage/leaks.`
                        : 'Set explicit resources.requests.memory and resources.limits.memory and check node memory pressure.',
                    'Check previous container logs for the workload running right before termination.',
                ],
                suggestedCommands: [
                    `kubectl logs ${podName} -c ${name} --previous${scope}`,
                    `kubectl top pod ${podName}${scope}`,
                ],
            });
        }

        // CrashLoopBackOff
        if (waiting?.reason === 'CrashLoopBackOff') {
            crashLoopContainers.add(name);
            matchedReasons.add('BackOff');
            const evidence: string[] = [`Restart count: ${restartCount}.`];
            if (lastTerminated) {
                evidence.push(
                    `Last termination: ${lastTerminated.reason || 'Unknown'} (exit code ${lastTerminated.exitCode ?? '?'}).`
                );
            }
            if (waiting.message) {
                evidence.push(waiting.message);
            }
            const logSnippet = extractNotableLogLines(redactedPrevLogs || redactedLogs, 4);
            if (logSnippet.length > 0) {
                evidence.push(`Recent error log lines:\n${logSnippet.join('\n')}`);
            }
            findings.push({
                code: 'CRASH_LOOP_BACKOFF',
                severity: 'critical',
                title: `CrashLoopBackOff in "${name}" (${restartCount} restart${restartCount === 1 ? '' : 's'})`,
                summary: `Container "${name}" repeatedly crashes shortly after starting and Kubernetes is backing off restarts.`,
                evidence,
                suggestions: [
                    'Inspect previous container logs to identify the startup crash or unhandled exception.',
                    'Verify command/args, required env vars, config files, and upstream dependency reachability.',
                    oomContainers.has(name)
                        ? 'This container also hit OOMKilled — prioritize raising or profiling memory first.'
                        : 'If the container exits too fast to exec in, debug a copy with an overridden sleep command.',
                ],
                suggestedCommands: [
                    `kubectl logs ${podName} -c ${name} --previous --tail=100${scope}`,
                    `kubectl debug ${podName} -it --copy-to=${podName}-debug --container=${name}${scope} -- sh`,
                ],
            });
        }

        // ImagePullBackOff / ErrImagePull / InvalidImageName
        if (
            waiting?.reason === 'ImagePullBackOff' ||
            waiting?.reason === 'ErrImagePull' ||
            waiting?.reason === 'InvalidImageName'
        ) {
            matchedReasons.add('Failed');
            matchedReasons.add('BackOff');
            const image = cSpec?.image || cs?.image || 'unknown image';
            const pullEvent = warningEvents.find(
                (ev) =>
                    (ev?.reason === 'Failed' || ev?.reason === 'ErrImagePull') &&
                    /pull|image|manifest/i.test(String(ev?.message || ''))
            );
            const detailMsg = String(pullEvent?.message || waiting.message || '');
            findings.push({
                code: 'IMAGE_PULL_BACKOFF',
                severity: 'critical',
                title: `Cannot pull image for "${name}" (${waiting.reason})`,
                summary: `Kubernetes could not pull "${image}".`,
                evidence: [
                    `Image: ${image}`,
                    ...(detailMsg ? [detailMsg] : []),
                ],
                suggestions: [classifyImagePullError(detailMsg)],
                suggestedCommands: [`kubectl describe pod ${podName}${scope}`],
            });
        }

        // CreateContainerConfigError / CreateContainerError
        if (
            waiting?.reason === 'CreateContainerConfigError' ||
            waiting?.reason === 'CreateContainerError'
        ) {
            matchedReasons.add('Failed');
            const msg = String(waiting.message || '');
            findings.push({
                code: 'CONFIG_ERROR',
                severity: 'critical',
                title: `Configuration error in "${name}" (${waiting.reason})`,
                summary: 'Container could not be created due to invalid or missing configuration.',
                evidence: [msg || `Waiting reason: ${waiting.reason}`],
                suggestions: [
                    'Check referenced ConfigMaps, Secrets, and key names in env/envFrom/volumeMounts.',
                    'Ensure the ConfigMap or Secret exists in the same namespace as the pod.',
                ],
                suggestedCommands: [`kubectl describe pod ${podName}${scope}`],
            });
        }

        // Other non-zero termination not already covered by OOMKilled or CrashLoop
        if (
            terminated &&
            typeof terminated.exitCode === 'number' &&
            terminated.exitCode !== 0 &&
            !oomContainers.has(name) &&
            !crashLoopContainers.has(name)
        ) {
            findings.push({
                code: 'CONTAINER_NON_ZERO_EXIT',
                severity: 'warning',
                title: `Container "${name}" exited with code ${terminated.exitCode}`,
                summary: `Container "${name}" terminated unexpectedly (${terminated.reason || 'Error'}).`,
                evidence: [
                    `Exit Code: ${terminated.exitCode}`,
                    ...(terminated.message ? [terminated.message] : []),
                ],
                suggestions: ['Review container logs to determine why the process exited.'],
                suggestedCommands: [`kubectl logs ${podName} -c ${name} --tail=100${scope}`],
            });
        }

        // Running but not ready
        if (
            pod?.status?.phase === 'Running' &&
            cs?.ready === false &&
            !waiting &&
            !terminated
        ) {
            findings.push({
                code: 'CONTAINER_NOT_READY',
                severity: 'warning',
                title: `Container "${name}" is running but not Ready`,
                summary: 'Traffic will not be routed to this pod until readiness succeeds.',
                evidence: [`State: running, Ready: false, Restarts: ${restartCount}.`],
                suggestions: [
                    'Check readinessProbe path, port, initialDelaySeconds, and timeout.',
                    'Inspect application logs for stalled startup or failing dependency checks.',
                ],
                suggestedCommands: [`kubectl logs ${podName} -c ${name} --tail=100${scope}`],
            });
        }

        // Advisory best-practice notes
        if (cSpec) {
            if (!cSpec?.resources?.limits?.memory) {
                findings.push({
                    code: 'MISSING_MEMORY_LIMIT',
                    severity: 'info',
                    title: `No memory limit set for "${name}"`,
                    summary: 'Unbounded memory usage makes OOM behavior unpredictable under node pressure.',
                    evidence: [`Container "${name}" has no resources.limits.memory configured.`],
                    suggestions: ['Set resources.requests.memory and resources.limits.memory based on observed usage.'],
                });
            }
            if (!cSpec?.readinessProbe && !cSpec?.livenessProbe) {
                findings.push({
                    code: 'MISSING_PROBES',
                    severity: 'info',
                    title: `No health probes configured for "${name}"`,
                    summary: 'Without readiness/liveness probes, Kubernetes cannot detect hung processes or avoid routing traffic during startup.',
                    evidence: [`Container "${name}" defines neither readinessProbe nor livenessProbe.`],
                    suggestions: ['Add a readinessProbe (and livenessProbe/startupProbe where appropriate).'],
                });
            }
        }
    }

    // Pod conditions: FailedScheduling
    const conditions: any[] = Array.isArray(pod?.status?.conditions) ? pod.status.conditions : [];
    const scheduledCond = conditions.find((c) => c?.type === 'PodScheduled');
    const schedulingEvents = warningEvents.filter((ev) => ev?.reason === 'FailedScheduling');
    if (
        (scheduledCond && scheduledCond.status === 'False' && scheduledCond.reason === 'Unschedulable') ||
        schedulingEvents.length > 0
    ) {
        matchedReasons.add('FailedScheduling');
        const msg = String(schedulingEvents[schedulingEvents.length - 1]?.message || scheduledCond?.message || '');
        findings.push({
            code: 'FAILED_SCHEDULING',
            severity: 'critical',
            title: 'Pod cannot be scheduled',
            summary: 'The Kubernetes scheduler could not place this pod onto any node.',
            evidence: [msg || 'PodScheduled condition is False (Unschedulable).'],
            suggestions: classifySchedulingError(msg),
            suggestedCommands: [`kubectl describe pod ${podName}${scope}`, 'kubectl get nodes -o wide'],
        });
    }

    // OOMKilling event without status yet
    const oomEvents = warningEvents.filter((ev) => ev?.reason === 'OOMKilling');
    if (oomEvents.length > 0 && oomContainers.size === 0) {
        matchedReasons.add('OOMKilling');
        findings.push({
            code: 'OOM_KILLED',
            severity: 'critical',
            title: 'OOMKilling event detected',
            summary: 'The kernel OOM killer terminated a process associated with this pod.',
            evidence: summarizeEvents(oomEvents, 3),
            suggestions: ['Raise resources.limits.memory or investigate memory spikes.'],
            suggestedCommands: [`kubectl top pod ${podName}${scope}`],
        });
    }

    // Volume mount / attach events
    const volumeEvents = warningEvents.filter(
        (ev) => ev?.reason === 'FailedMount' || ev?.reason === 'FailedAttachVolume'
    );
    if (volumeEvents.length > 0) {
        matchedReasons.add('FailedMount');
        matchedReasons.add('FailedAttachVolume');
        findings.push({
            code: 'VOLUME_MOUNT_FAILED',
            severity: 'critical',
            title: 'Volume attach or mount failed',
            summary: 'One or more volumes could not be attached or mounted into the pod.',
            evidence: summarizeEvents(volumeEvents, 3),
            suggestions: [
                'Verify referenced PVCs, ConfigMaps, and Secrets exist and are Bound.',
                'Check volume accessModes (e.g., ReadWriteOnce conflicts across nodes).',
            ],
            suggestedCommands: [`kubectl describe pod ${podName}${scope}`],
        });
    }

    // Probe failures
    const probeEvents = warningEvents.filter((ev) => ev?.reason === 'Unhealthy');
    if (probeEvents.length > 0) {
        matchedReasons.add('Unhealthy');
        const evidence = summarizeEvents(probeEvents, 4);
        findings.push({
            code: 'PROBE_FAILED',
            severity: 'warning',
            title: 'Health probe failures detected',
            summary: 'One or more liveness, readiness, or startup probes failed.',
            evidence,
            suggestions: [
                'Verify probe path, port, headers, and timeout match the container listener.',
                'For slow-starting apps, add a startupProbe or increase initialDelaySeconds.',
            ],
            suggestedCommands: [`kubectl logs ${podName} --tail=100${scope}`],
        });
    }

    return { findings, matchedReasons };
}

function analyzeWorkload(
    kind: string,
    resource: any,
    events: any[],
    scope: string,
    name: string
): { findings: DiagnosticFinding[]; matchedReasons: Set<string> } {
    const findings: DiagnosticFinding[] = [];
    const matchedReasons = new Set<string>();
    const lowerKind = kind.toLowerCase();

    if (lowerKind === 'job') {
        const conditions: any[] = Array.isArray(resource?.status?.conditions) ? resource.status.conditions : [];
        const failedCond = conditions.find((c) => c?.type === 'Failed' && c?.status === 'True');
        const failedCount = typeof resource?.status?.failed === 'number' ? resource.status.failed : 0;
        if (failedCond || failedCount > 0) {
            findings.push({
                code: 'JOB_BACKOFF_EXCEEDED',
                severity: 'critical',
                title: `Job failed${failedCond?.reason ? ` (${failedCond.reason})` : ''}`,
                summary: failedCond?.message || `Job recorded ${failedCount} failed pod attempt(s).`,
                evidence: [
                    `Failed attempts: ${failedCount}, Succeeded: ${resource?.status?.succeeded || 0}`,
                    ...(failedCond?.message ? [failedCond.message] : []),
                ],
                suggestions: ['Inspect logs from the failed Job pods and verify exit codes/timeouts.'],
                suggestedCommands: [`kubectl logs job/${name} --all-containers=true --tail=100${scope}`],
            });
        }
        return { findings, matchedReasons };
    }

    if (lowerKind === 'daemonset') {
        const desired = resource?.status?.desiredNumberScheduled || 0;
        const ready = resource?.status?.numberReady || 0;
        if (desired > 0 && ready < desired) {
            findings.push({
                code: 'WORKLOAD_REPLICAS_UNAVAILABLE',
                severity: ready === 0 ? 'critical' : 'warning',
                title: `DaemonSet only has ${ready}/${desired} pods ready`,
                summary: 'Not all targeted nodes have a ready DaemonSet pod.',
                evidence: [`Desired: ${desired}, Ready: ${ready}, Current: ${resource?.status?.currentNumberScheduled || 0}.`],
                suggestions: ['Inspect unready pods and node taints/resources.'],
                suggestedCommands: [`kubectl describe ds ${name}${scope}`],
            });
        }
        return { findings, matchedReasons };
    }

    // Deployment / StatefulSet / ReplicaSet
    const desired = resource?.spec?.replicas ?? 1;
    if (desired === 0) {
        findings.push({
            code: 'SCALED_TO_ZERO',
            severity: 'info',
            title: `${kind} is scaled to 0 replicas`,
            summary: 'No pods are expected to run while replicas is set to 0.',
            evidence: ['spec.replicas is 0.'],
            suggestions: [`Scale up if this was unintentional: kubectl scale ${lowerKind}/${name} --replicas=1${scope}`],
        });
        return { findings, matchedReasons };
    }

    const conditions: any[] = Array.isArray(resource?.status?.conditions) ? resource.status.conditions : [];
    const replicaFailure = conditions.find((c) => c?.type === 'ReplicaFailure' && c?.status === 'True');
    const progressing = conditions.find((c) => c?.type === 'Progressing');
    if (replicaFailure) {
        findings.push({
            code: 'DEPLOYMENT_PROGRESS_DEADLINE',
            severity: 'critical',
            title: `Replica failure (${replicaFailure.reason || 'ReplicaFailure'})`,
            summary: replicaFailure.message || 'Controller failed to create or update replicas.',
            evidence: [replicaFailure.message || `Condition ReplicaFailure=True`],
            suggestions: ['Inspect ReplicaSet events, quotas, RBAC permissions, and pod specs.'],
            suggestedCommands: [`kubectl describe ${lowerKind} ${name}${scope}`],
        });
    } else if (progressing && progressing.status === 'False') {
        matchedReasons.add('ProgressDeadlineExceeded');
        findings.push({
            code: 'DEPLOYMENT_PROGRESS_DEADLINE',
            severity: 'critical',
            title: `Rollout stalled (${progressing.reason || 'ProgressDeadlineExceeded'})`,
            summary: progressing.message || 'The rollout did not complete before the progress deadline.',
            evidence: [progressing.message || 'Progressing condition is False.'],
            suggestions: [
                'Inspect the newest ReplicaSet and its pods for CrashLoopBackOff, ImagePullBackOff, or scheduling failures.',
                'Consider rolling back to the previous healthy revision if a recent deploy introduced the failure.',
            ],
            suggestedCommands: [
                `kubectl rollout status ${lowerKind}/${name}${scope}`,
                `kubectl rollout undo ${lowerKind}/${name}${scope}`,
            ],
        });
    }

    const ready = resource?.status?.readyReplicas || 0;
    const unavailable = resource?.status?.unavailableReplicas || 0;
    if (ready < desired || unavailable > 0) {
        findings.push({
            code: 'WORKLOAD_REPLICAS_UNAVAILABLE',
            severity: ready === 0 ? 'critical' : 'warning',
            title: `Only ${ready}/${desired} replicas ready`,
            summary: unavailable > 0
                ? `${unavailable} replica(s) are currently unavailable.`
                : 'Desired replica count has not yet been reached.',
            evidence: [`Desired: ${desired}, Ready: ${ready}, Unavailable: ${unavailable}.`],
            suggestions: ['Diagnose the failing or pending pods owned by this workload for root cause.'],
            suggestedCommands: [`kubectl describe ${lowerKind} ${name}${scope}`],
        });
    }

    // Bubble up relevant warning event hints on workloads without duplicating generic fallback
    const warningEvents = getWarningEvents(events);
    if (warningEvents.length > 0 && findings.length === 0) {
        findings.push({
            code: 'WARNING_EVENTS',
            severity: 'warning',
            title: `${warningEvents.length} warning event(s) recorded`,
            summary: 'Warning events were emitted for this resource.',
            evidence: summarizeEvents(warningEvents, 4),
            suggestions: ['Inspect events and owned pods to confirm whether the issue is transient.'],
        });
        for (const ev of warningEvents) {
            if (ev?.reason) {
                matchedReasons.add(String(ev.reason));
            }
        }
    }

    return { findings, matchedReasons };
}

function analyzeService(
    service: any,
    related: DiagnoseInput['related'],
    scope: string,
    name: string
): DiagnosticFinding[] {
    const findings: DiagnosticFinding[] = [];
    const selector: Record<string, string> | undefined = service?.spec?.selector;
    if (!selector || Object.keys(selector).length === 0) {
        return findings;
    }

    const selectorStr = Object.entries(selector)
        .map(([k, v]) => `${k}=${v}`)
        .join(',');

    const subsets: any[] = Array.isArray(related?.endpoints?.subsets) ? related.endpoints.subsets : [];
    const readyAddresses = subsets.reduce(
        (sum, subset) => sum + (Array.isArray(subset?.addresses) ? subset.addresses.length : 0),
        0
    );
    const matchingPods: any[] = Array.isArray(related?.matchingPods) ? related.matchingPods : [];

    if (readyAddresses === 0 && related?.endpoints !== undefined) {
        if (matchingPods.length === 0 && related?.matchingPods !== undefined) {
            findings.push({
                code: 'SERVICE_NO_ENDPOINTS',
                severity: 'critical',
                title: 'Service selector matches 0 pods',
                summary: `No pods match selector "${selectorStr}", so this Service has zero ready endpoints.`,
                evidence: [`Selector: ${selectorStr}`, 'Ready endpoint addresses: 0', 'Matching pods: 0'],
                suggestions: [
                    'Compare spec.selector against the target pod template labels.',
                    'Verify the target Deployment/StatefulSet is running in the same namespace.',
                ],
                suggestedCommands: [`kubectl get pods -l ${selectorStr}${scope}`],
            });
        } else {
            const podSummary = matchingPods
                .slice(0, 5)
                .map((p) => `${p?.metadata?.name || 'pod'} (${p?.status?.phase || 'Unknown'})`);
            findings.push({
                code: 'SERVICE_NO_ENDPOINTS',
                severity: 'critical',
                title: 'Service has 0 ready endpoints',
                summary:
                    matchingPods.length > 0
                        ? `${matchingPods.length} pod(s) match the selector, but none are Ready to receive traffic.`
                        : 'Endpoints object has no ready backend addresses.',
                evidence: [
                    `Selector: ${selectorStr}`,
                    'Ready endpoint addresses: 0',
                    ...podSummary,
                ],
                suggestions: ['Diagnose the matching pods to fix startup or readinessProbe failures.'],
                suggestedCommands: [`kubectl get endpoints ${name}${scope}`, `kubectl get pods -l ${selectorStr}${scope}`],
            });
        }
    }

    // Numeric targetPort mismatch check against matching pods' declared containerPorts
    const svcPorts: any[] = Array.isArray(service?.spec?.ports) ? service.spec.ports : [];
    if (matchingPods.length > 0 && svcPorts.length > 0) {
        const declaredPorts = new Set<number>();
        const declaredNames = new Set<string>();
        for (const pod of matchingPods) {
            const containers: any[] = Array.isArray(pod?.spec?.containers) ? pod.spec.containers : [];
            for (const c of containers) {
                const cPorts: any[] = Array.isArray(c?.ports) ? c.ports : [];
                for (const cp of cPorts) {
                    if (typeof cp?.containerPort === 'number') {
                        declaredPorts.add(cp.containerPort);
                    }
                    if (typeof cp?.name === 'string') {
                        declaredNames.add(cp.name);
                    }
                }
            }
        }
        if (declaredPorts.size > 0 || declaredNames.size > 0) {
            for (const sp of svcPorts) {
                const targetPort = sp?.targetPort ?? sp?.port;
                const mismatchNumeric =
                    typeof targetPort === 'number' && !declaredPorts.has(targetPort);
                const mismatchNamed =
                    typeof targetPort === 'string' && !declaredNames.has(targetPort);
                if (mismatchNumeric || mismatchNamed) {
                    findings.push({
                        code: 'SERVICE_PORT_MISMATCH',
                        severity: 'warning',
                        title: `Service targetPort "${targetPort}" not declared on matching pods`,
                        summary: 'Traffic forwarded by this Service may fail to connect if the container listens on a different port.',
                        evidence: [
                            `Service port ${sp?.port} -> targetPort ${targetPort}`,
                            `Declared containerPorts: ${Array.from(declaredPorts).join(', ') || 'none'}`,
                            ...(declaredNames.size > 0 ? [`Declared port names: ${Array.from(declaredNames).join(', ')}`] : []),
                        ],
                        suggestions: ['Align Service spec.ports[].targetPort with the container listening port/name.'],
                    });
                }
            }
        }
    }

    return findings;
}

function analyzePvc(pvc: any, events: any[], scope: string, name: string): { findings: DiagnosticFinding[]; matchedReasons: Set<string> } {
    const findings: DiagnosticFinding[] = [];
    const matchedReasons = new Set<string>();
    const phase = pvc?.status?.phase;
    const warningEvents = getWarningEvents(events);

    if (phase === 'Pending' || phase === 'Lost') {
        const provEvents = warningEvents.filter(
            (ev) => ev?.reason === 'ProvisioningFailed' || ev?.reason === 'WaitForFirstConsumer'
        );
        for (const ev of provEvents) {
            if (ev?.reason) {
                matchedReasons.add(String(ev.reason));
            }
        }
        findings.push({
            code: 'PVC_PENDING',
            severity: phase === 'Lost' ? 'critical' : 'warning',
            title: `PVC is ${phase}`,
            summary:
                phase === 'Lost'
                    ? 'The bound PersistentVolume has been lost.'
                    : 'This PersistentVolumeClaim has not bound to a PersistentVolume yet.',
            evidence: [
                `Phase: ${phase}`,
                `StorageClass: ${pvc?.spec?.storageClassName || '(default)'}`,
                ...summarizeEvents(provEvents, 3),
            ],
            suggestions: [
                'Check that the StorageClass exists and its provisioner is running.',
                'If binding mode is WaitForFirstConsumer, ensure a Pod referencing this PVC can be scheduled.',
            ],
            suggestedCommands: [`kubectl describe pvc ${name}${scope}`],
        });
    }

    return { findings, matchedReasons };
}

function analyzeNode(node: any, name: string): DiagnosticFinding[] {
    const findings: DiagnosticFinding[] = [];
    const conditions: any[] = Array.isArray(node?.status?.conditions) ? node.status.conditions : [];
    const ready = conditions.find((c) => c?.type === 'Ready');
    if (ready && ready.status !== 'True') {
        findings.push({
            code: 'NODE_NOT_READY',
            severity: 'critical',
            title: `Node "${name}" is NotReady`,
            summary: ready.message || 'The kubelet on this node is not reporting Ready.',
            evidence: [`Ready=${ready.status} (${ready.reason || 'unknown'})`],
            suggestions: ['Inspect kubelet status, container runtime health, and node network connectivity.'],
            suggestedCommands: [`kubectl describe node ${name}`],
        });
    }

    for (const pressureType of ['MemoryPressure', 'DiskPressure', 'PIDPressure', 'NetworkUnavailable']) {
        const cond = conditions.find((c) => c?.type === pressureType && c?.status === 'True');
        if (cond) {
            findings.push({
                code: 'NODE_PRESSURE',
                severity: 'warning',
                title: `Node reports ${pressureType}`,
                summary: cond.message || `Condition ${pressureType} is True on node "${name}".`,
                evidence: [`${pressureType}=True (${cond.reason || 'unknown'})`],
                suggestions: ['Investigate resource exhaustion on this node and consider draining or resizing it.'],
                suggestedCommands: [`kubectl top node ${name}`, `kubectl describe node ${name}`],
            });
        }
    }

    return findings;
}

function buildHeadline(kind: string, name: string, findings: DiagnosticFinding[]): string {
    const primary = findings[0];
    if (!primary || primary.code === 'HEALTHY') {
        return `No active failures detected for ${kind}/${name}`;
    }
    if (primary.severity === 'info') {
        const count = findings.length;
        return `No active failures for ${kind}/${name} (${count} advisory note${count === 1 ? '' : 's'})`;
    }
    return primary.title;
}

function buildChatPrompt(
    report: Omit<DiagnosticReport, 'chatPrompt'>,
    sanitizedSpec: unknown,
    redactedEvents: string[],
    redactedLogs: string | undefined,
    redactedPrevLogs: string | undefined
): string {
    const parts: string[] = [
        `Help me debug this Kubernetes issue:`,
        ``,
        `- **Resource:** ${report.kind}/${report.name}`,
        `- **Namespace:** ${report.namespace || 'cluster-scoped'}`,
        `- **Context:** ${report.context || 'default'}`,
        `- **Overall Severity:** ${report.overallSeverity.toUpperCase()}`,
        `- **Headline:** ${report.headline}`,
    ];

    if (report.redactionCount > 0) {
        parts.push(`- **Privacy:** ${report.redactionCount} sensitive value(s) were automatically redacted.`);
    }

    parts.push('', '## Deterministic Findings');
    for (const f of report.findings) {
        parts.push(`- **[${f.severity.toUpperCase()}] ${f.title}** (\`${f.code}\`): ${f.summary}`);
        for (const ev of f.evidence.slice(0, 3)) {
            parts.push(`  - Evidence: ${ev.replace(/\r?\n/g, ' | ')}`);
        }
    }

    if (redactedEvents.length > 0) {
        parts.push('', '## Recent Events', ...redactedEvents.map((line) => `- ${line}`));
    }

    const prevTail = tailLines(redactedPrevLogs, 25);
    if (prevTail.length > 0) {
        parts.push('', '## Previous Container Logs (tail)', '```text', ...prevTail, '```');
    }

    const logTail = tailLines(redactedLogs, 35);
    if (logTail.length > 0) {
        parts.push('', '## Recent Logs (tail)', '```text', ...logTail, '```');
    }

    if (sanitizedSpec && typeof sanitizedSpec === 'object') {
        const specJson = JSON.stringify(sanitizedSpec, null, 2);
        const cappedSpec = specJson.length > 3500 ? `${specJson.slice(0, 3500)}\n... (truncated)` : specJson;
        parts.push('', '## Sanitized Resource Snapshot', '```json', cappedSpec, '```');
    }

    parts.push(
        '',
        'Please explain the most likely root cause, confirm what to verify next, and propose a minimal YAML patch or kubectl command to fix it.'
    );

    return parts.join('\n');
}

function renderDiagnosticMarkdown(
    report: DiagnosticReport,
    redactedDescribe: string | undefined,
    redactedEvents: string[],
    redactedLogs: string | undefined,
    redactedPrevLogs: string | undefined
): string {
    const sections: string[] = [
        `# Diagnostic Report: ${report.kind}/${report.name}`,
        `- **Status:** ${report.overallSeverity.toUpperCase()} — ${report.headline}`,
        `- **Context:** ${report.context || 'default'}`,
        `- **Namespace:** ${report.namespace || 'cluster-scoped'}`,
        `- **Generated:** ${report.generatedAt}`,
    ];

    if (report.redactionCount > 0) {
        sections.push(`- **Redactions:** ${report.redactionCount} sensitive value(s) scrubbed`);
    }

    sections.push('', '## Root-Cause Findings');
    for (const f of report.findings) {
        sections.push(
            '',
            `### [${f.severity.toUpperCase()}] ${f.title}`,
            `${f.summary}`
        );
        if (f.evidence.length > 0) {
            sections.push('', '**Evidence:**');
            for (const ev of f.evidence) {
                sections.push(`- ${ev.replace(/\r?\n/g, '\n  ')}`);
            }
        }
        if (f.suggestions.length > 0) {
            sections.push('', '**Suggested Actions:**');
            for (const s of f.suggestions) {
                sections.push(`- ${s}`);
            }
        }
        if (f.suggestedCommands && f.suggestedCommands.length > 0) {
            sections.push('', '**Commands:**', '```sh', ...f.suggestedCommands, '```');
        }
    }

    sections.push('', '## Events');
    if (redactedEvents.length === 0) {
        sections.push('_No events found._');
    } else {
        for (const ev of redactedEvents) {
            sections.push(`- ${ev}`);
        }
    }

    if (redactedPrevLogs) {
        sections.push(
            '',
            '## Previous Container Logs (tail 100)',
            '```text',
            tailLines(redactedPrevLogs, 100).join('\n') || '(no logs)',
            '```'
        );
    }

    if (redactedLogs !== undefined) {
        sections.push(
            '',
            '## Recent Logs (tail 100)',
            '```text',
            tailLines(redactedLogs, 100).join('\n') || '(no logs)',
            '```'
        );
    }

    if (redactedDescribe !== undefined) {
        sections.push(
            '',
            '## Describe',
            '```text',
            redactedDescribe || '(empty)',
            '```'
        );
    }

    sections.push(
        '',
        '---',
        '',
        '## Chat Handover Prompt (Redacted)',
        '```markdown',
        report.chatPrompt,
        '```'
    );

    return sections.join('\n');
}

export function analyzeResource(input: DiagnoseInput): DiagnosticAnalysisOutput {
    const kind = input.displayKind || input.resourceType;
    const lowerKind = kind.toLowerCase();
    const scope = buildScopeFlags(input.namespace, input.context);
    const events = Array.isArray(input.events) ? input.events : [];

    // Redact inputs once so findings, markdown report, and chat prompt are all scrubbed
    let redactionCount = 0;
    const redactedLogsRes = input.logs !== undefined ? redactText(input.logs) : undefined;
    if (redactedLogsRes) {
        redactionCount += redactedLogsRes.count;
    }
    const redactedPrevLogsRes =
        input.previousLogs !== undefined ? redactText(input.previousLogs) : undefined;
    if (redactedPrevLogsRes) {
        redactionCount += redactedPrevLogsRes.count;
    }
    const redactedDescribeRes =
        input.describe !== undefined ? redactText(input.describe) : undefined;
    if (redactedDescribeRes) {
        redactionCount += redactedDescribeRes.count;
    }
    const redactedSpecRes = sanitizeResourceForPrompt(input.resource);
    redactionCount += redactedSpecRes.count;

    const redactedEventsList = events.map((ev) => {
        const res = redactText(String(ev?.message || '-'));
        redactionCount += res.count;
        return {
            ...ev,
            message: res.text,
        };
    });

    let findings: DiagnosticFinding[] = [];
    const matchedReasons = new Set<string>();

    if (lowerKind === 'pod' || lowerKind === 'pods') {
        const res = analyzePod(
            redactedSpecRes.resource,
            redactedEventsList,
            redactedLogsRes?.text,
            redactedPrevLogsRes?.text,
            scope,
            input.name
        );
        findings = res.findings;
        for (const r of res.matchedReasons) {
            matchedReasons.add(r);
        }
    } else if (
        ['deployment', 'deployments', 'statefulset', 'statefulsets', 'replicaset', 'replicasets', 'daemonset', 'daemonsets', 'job', 'jobs'].includes(lowerKind)
    ) {
        const res = analyzeWorkload(
            kind,
            redactedSpecRes.resource,
            redactedEventsList,
            scope,
            input.name
        );
        findings = res.findings;
        for (const r of res.matchedReasons) {
            matchedReasons.add(r);
        }
    } else if (lowerKind === 'service' || lowerKind === 'services' || lowerKind === 'svc') {
        findings = analyzeService(redactedSpecRes.resource, input.related, scope, input.name);
    } else if (lowerKind === 'persistentvolumeclaim' || lowerKind === 'pvc') {
        const res = analyzePvc(redactedSpecRes.resource, redactedEventsList, scope, input.name);
        findings = res.findings;
        for (const r of res.matchedReasons) {
            matchedReasons.add(r);
        }
    } else if (lowerKind === 'node' || lowerKind === 'nodes') {
        findings = analyzeNode(redactedSpecRes.resource, input.name);
    }

    // Surface any unmatched warning events so no resource kind loses warning visibility
    const unmatchedWarnings = getWarningEvents(redactedEventsList).filter(
        (ev) => !ev?.reason || !matchedReasons.has(String(ev.reason))
    );
    if (unmatchedWarnings.length > 0 && !findings.some((f) => f.code === 'WARNING_EVENTS')) {
        const uniqueReasons = Array.from(
            new Set(unmatchedWarnings.map((ev) => String(ev?.reason || 'Warning')))
        ).join(', ');
        findings.push({
            code: 'WARNING_EVENTS',
            severity: 'warning',
            title: `Unresolved warning events (${uniqueReasons})`,
            summary: `${unmatchedWarnings.length} warning event(s) were emitted for ${kind}/${input.name}.`,
            evidence: summarizeEvents(unmatchedWarnings, 5),
            suggestions: ['Review the warning messages above alongside the resource Describe output.'],
        });
    }

    // Sort highest severity first
    findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

    if (findings.length === 0) {
        findings.push({
            code: 'HEALTHY',
            severity: 'healthy',
            title: 'No issues detected',
            summary: `Deterministic checks found no active failures or warnings for ${kind}/${input.name}.`,
            evidence: [],
            suggestions: ['If you are still seeing unexpected behavior, check application logs or hand off to Chat.'],
        });
    }

    const overallSeverity = findings[0].severity;
    const headline = buildHeadline(kind, input.name, findings);
    const formattedEvents = summarizeEvents(redactedEventsList, 15);
    const promptEvents = summarizeEvents(redactedEventsList, 8);

    const baseReport: Omit<DiagnosticReport, 'chatPrompt'> = {
        kind,
        name: input.name,
        namespace: input.namespace,
        context: input.context,
        generatedAt: new Date().toISOString(),
        overallSeverity,
        headline,
        findings,
        redactionCount,
    };

    const chatPrompt = buildChatPrompt(
        baseReport,
        redactedSpecRes.resource,
        promptEvents,
        redactedLogsRes?.text,
        redactedPrevLogsRes?.text
    );

    const report: DiagnosticReport = {
        ...baseReport,
        chatPrompt,
    };

    const markdown = renderDiagnosticMarkdown(
        report,
        redactedDescribeRes?.text,
        formattedEvents,
        redactedLogsRes?.text,
        redactedPrevLogsRes?.text
    );

    return { report, markdown };
}

export type PodDebugMode = 'ephemeral' | 'copy-image' | 'copy-override';

export type PodDebugProfile =
    | ''
    | 'general'
    | 'baseline'
    | 'netadmin'
    | 'restricted'
    | 'sysadmin';

export interface PodDebugCommandOptions {
    mode: PodDebugMode;
    podName: string;
    namespace?: string;
    context?: string;
    /** Debug container image (used for ephemeral & copy-image modes). */
    image?: string;
    /** Target container name (--target in ephemeral, --container in copy-override). */
    targetContainer?: string;
    /** Name for the cloned pod (--copy-to in copy-* modes). */
    copyPodName?: string;
    /** Optional replacement image for targetContainer in copy-override mode. */
    overrideImage?: string;
    /** Optional security profile (--profile). */
    profile?: PodDebugProfile;
    /** Share process namespace in copy-* modes (defaults to true in kubectl). */
    shareProcesses?: boolean;
    /** Schedule copied pod on the same node (--same-node). */
    sameNode?: boolean;
    /** Delete the copied pod automatically after the debug command exits (copy-* modes only). */
    autoCleanup?: boolean;
    /** Optional shell/command appended after `--`. */
    command?: string;
}

function quoteShellArg(arg: string): string {
    if (/^[a-zA-Z0-9_./:=,@-]+$/.test(arg)) {
        return arg;
    }
    return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/**
 * Generates a valid DNS-1123 copy pod name capped at 63 characters.
 */
export function buildDefaultCopyPodName(podName: string): string {
    const suffix = '-debug';
    const maxBase = 63 - suffix.length;
    const base = podName.slice(0, maxBase).replace(/-+$/, '') || 'pod';
    return `${base}${suffix}`;
}

/**
 * Builds a shell-safe `kubectl debug` command supporting:
 * - `ephemeral`: attach an ephemeral container to a live pod
 * - `copy-image`: clone pod via `--copy-to` and attach a debug sidecar image
 * - `copy-override`: clone a crashing pod and override a container's command/image
 */
export function buildPodDebugCommand(options: PodDebugCommandOptions): string {
    const args: string[] = ['kubectl', 'debug', '-it', options.podName];

    if (options.mode === 'ephemeral') {
        if (options.image?.trim()) {
            args.push(`--image=${options.image.trim()}`);
        }
        if (options.targetContainer?.trim()) {
            args.push(`--target=${options.targetContainer.trim()}`);
        }
        if (options.profile) {
            args.push(`--profile=${options.profile}`);
        }
    } else {
        const copyName =
            options.copyPodName?.trim() || buildDefaultCopyPodName(options.podName);
        args.push(`--copy-to=${copyName}`);

        if (options.mode === 'copy-image') {
            if (options.image?.trim()) {
                args.push(`--image=${options.image.trim()}`);
            }
            if (options.profile) {
                args.push(`--profile=${options.profile}`);
            }
        } else {
            // copy-override
            if (options.targetContainer?.trim()) {
                args.push(`--container=${options.targetContainer.trim()}`);
                if (options.overrideImage?.trim()) {
                    args.push(
                        `--set-image=${options.targetContainer.trim()}=${options.overrideImage.trim()}`
                    );
                }
            }
        }

        if (options.shareProcesses === false) {
            args.push('--share-processes=false');
        }
        if (options.sameNode) {
            args.push('--same-node');
        }
    }

    if (options.namespace?.trim()) {
        args.push('-n', options.namespace.trim());
    }
    if (options.context?.trim()) {
        args.push('--context', options.context.trim());
    }

    const base = args.map(quoteShellArg).join(' ');
    const cmd = options.command?.trim();
    const debugInvocation = cmd ? `${base} -- ${cmd}` : base;

    if (options.mode !== 'ephemeral' && options.autoCleanup) {
        const copyName =
            options.copyPodName?.trim() || buildDefaultCopyPodName(options.podName);
        const deleteArgs: string[] = ['kubectl', 'delete', 'pod', copyName];
        if (options.namespace?.trim()) {
            deleteArgs.push('-n', options.namespace.trim());
        }
        if (options.context?.trim()) {
            deleteArgs.push('--context', options.context.trim());
        }
        deleteArgs.push('--ignore-not-found');
        return `${debugInvocation}; ${deleteArgs.map(quoteShellArg).join(' ')}`;
    }

    return debugInvocation;
}

import { globalStore } from '../store/store';

function quoteShellArg(arg: string): string {
    if (/^[a-zA-Z0-9_./:=,@-]+$/.test(arg)) {
        return arg;
    }
    return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export class HelperUtils {
    static prepareCommand(command: string) {
        let cmd = command;
        if (!globalStore.context) {
            cmd = cmd.replace(/{{context}}/g, '');
        } else {
            cmd = cmd.replace(/{{context}}/g, `--context=${quoteShellArg(globalStore.context)}`);
        }
        if (!globalStore.namespace) {
            cmd = cmd.replace(/{{namespace}}/g, '--all-namespaces');
        } else {
            cmd = cmd.replace(/{{namespace}}/g, `--namespace=${quoteShellArg(globalStore.namespace)}`);
        }
        return cmd;
    }

    static buildKubectlTerminalCommand(
        subcommandArgs: string[],
        options: { namespaced?: boolean; allNamespaces?: boolean } = {}
    ): string {
        const args = ['kubectl', ...subcommandArgs];
        if (options.namespaced !== false) {
            if (globalStore.namespace) {
                args.push('-n', globalStore.namespace);
            } else if (options.allNamespaces) {
                args.push('--all-namespaces');
            }
        }
        if (globalStore.context) {
            args.push('--context', globalStore.context);
        }
        return args.map(quoteShellArg).join(' ');
    }

    static escapeRegex(string: string) {
        return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    static approximateTextWidth(title: string, content: string, titleFontSize = 16, contentFontSize = 14) {
        // Average proportional font width factor ≈ 0.6 * font size per character
        const approxTitleWidth = title.length * titleFontSize * 0.6;
        const approxContentWidth = content.length * contentFontSize * 0.6;
        return Math.max(approxTitleWidth, approxContentWidth);
    }
}

export type LogLevel = 'error' | 'warn' | 'info' | 'debug' | 'unknown';

export interface ParsedLogEntry {
    id: string;
    kind: 'log';
    lineNumber: number;
    raw: string;
    timestamp?: string;
    timestampMs?: number;
    podPrefix?: string;
    message: string;
    level: LogLevel;
    json?: Record<string, unknown>;
    stackLines: string[];
}

export interface CorrelatedEventEntry {
    id: string;
    kind: 'event';
    timestamp: string;
    timestampMs: number;
    eventType: 'Warning' | 'Normal';
    reason: string;
    message: string;
    count?: number;
}

export type LogTimelineItem = ParsedLogEntry | CorrelatedEventEntry;

export type FieldOperator = '=' | '!=' | '>' | '>=' | '<' | '<=' | '~';

export type LogFilterToken =
    | { kind: 'field'; key: string; op: FieldOperator; value: string }
    | { kind: 'text'; value: string; negate: boolean };

const POD_PREFIX_RE = /^(\[[^\]\s]+\]) (.*)$/;
const K8S_TIMESTAMP_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})) (.*)$/;

const ERROR_TEXT_RE =
    /(?:^|[\s\[(\{,:="'])(?:FATAL|PANIC|CRITICAL|CRIT|ERROR|ERR|EXCEPTION|TRACEBACK)(?:$|[\s\])\}:,="'])/i;
const WARN_TEXT_RE =
    /(?:^|[\s\[(\{,:="'])(?:WARN|WARNING)(?:$|[\s\])\}:,="'])/i;
const DEBUG_TEXT_RE =
    /(?:^|[\s\[(\{,:="'])(?:DEBUG|DBG|TRACE)(?:$|[\s\])\}:,="'])/i;
const INFO_TEXT_RE =
    /(?:^|[\s\[(\{,:="'])(?:INFO|INF|NOTICE)(?:$|[\s\])\}:,="'])/i;

const STACK_FRAME_RE =
    /^(?:\s+at\s+\S|\s*Caused by:|\s+\.\.\.\s+\d+\s+more|\s+File "[^"]+", line \d+|goroutine \d+\s+\[|\t\S+\.go:\d+|\s+\S+\.go:\d+)/;

const PYTHON_TRACEBACK_START_RE = /^Traceback \(most recent call last\):/i;
const LOGFMT_PAIR_RE = /\b([A-Za-z0-9_.-]+)=(?:"([^"]*)"|'([^']*)'|([^\s]+))/g;

function normalizeLevel(value: unknown): LogLevel {
    if (typeof value === 'number') {
        if (value >= 50) return 'error';
        if (value >= 40) return 'warn';
        if (value >= 30) return 'info';
        if (value >= 10) return 'debug';
        return 'unknown';
    }
    if (typeof value !== 'string') {
        return 'unknown';
    }
    const lower = value.trim().toLowerCase();
    if (['error', 'err', 'fatal', 'panic', 'critical', 'crit', 'severe', 'emerg', 'alert'].includes(lower)) {
        return 'error';
    }
    if (['warn', 'warning', 'wrn'].includes(lower)) {
        return 'warn';
    }
    if (['info', 'inf', 'information', 'notice'].includes(lower)) {
        return 'info';
    }
    if (['debug', 'dbg', 'trace', 'verbose'].includes(lower)) {
        return 'debug';
    }
    return 'unknown';
}

export function detectTextLevel(line: string): LogLevel {
    if (ERROR_TEXT_RE.test(line)) return 'error';
    if (WARN_TEXT_RE.test(line)) return 'warn';
    if (DEBUG_TEXT_RE.test(line)) return 'debug';
    if (INFO_TEXT_RE.test(line)) return 'info';
    return 'unknown';
}

function tryParseJsonObject(text: string): Record<string, unknown> | undefined {
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
        return undefined;
    }
    try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
    } catch {
        // not valid JSON
    }
    return undefined;
}

function extractJsonTimestamp(obj: Record<string, unknown>): { iso: string; ms: number } | undefined {
    for (const key of ['timestamp', 'time', 'ts', '@timestamp', 'date']) {
        const val = obj[key];
        if (typeof val === 'string') {
            const ms = Date.parse(val);
            if (!Number.isNaN(ms)) {
                return { iso: new Date(ms).toISOString(), ms };
            }
        } else if (typeof val === 'number' && val > 1e9) {
            const ms = val > 1e12 ? val : val * 1000;
            return { iso: new Date(ms).toISOString(), ms };
        }
    }
    return undefined;
}

function extractJsonLevel(obj: Record<string, unknown>): LogLevel {
    for (const key of ['level', 'lvl', 'severity', 'levelname', 'log.level']) {
        if (key in obj) {
            const lvl = normalizeLevel(obj[key]);
            if (lvl !== 'unknown') {
                return lvl;
            }
        }
    }
    const nestedLog = obj.log;
    if (nestedLog && typeof nestedLog === 'object' && !Array.isArray(nestedLog)) {
        const lvl = normalizeLevel((nestedLog as Record<string, unknown>).level);
        if (lvl !== 'unknown') {
            return lvl;
        }
    }
    return 'unknown';
}

function isStackContinuation(message: string, prevEntry: ParsedLogEntry | undefined, inPythonTraceback: boolean): boolean {
    if (!prevEntry) {
        return false;
    }
    if (STACK_FRAME_RE.test(message)) {
        return true;
    }
    if (inPythonTraceback && /^\s+\S/.test(message)) {
        return true;
    }
    return false;
}

/**
 * Parses raw Kubernetes log output into structured entries, extracting optional
 * pod prefixes, RFC3339 timestamps, JSON objects, log levels, and folding
 * stack-trace continuation lines onto their parent entry.
 */
export function parseLogText(rawText: string): ParsedLogEntry[] {
    if (!rawText) {
        return [];
    }

    const lines = rawText.split(/\r?\n/);
    const entries: ParsedLogEntry[] = [];
    let inPythonTraceback = false;

    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        if (i === lines.length - 1 && raw === '') {
            continue;
        }

        let rest = raw;
        let podPrefix: string | undefined;
        let timestamp: string | undefined;
        let timestampMs: number | undefined;

        const prefixMatch = rest.match(POD_PREFIX_RE);
        if (prefixMatch) {
            podPrefix = prefixMatch[1];
            rest = prefixMatch[2];
        }

        const tsMatch = rest.match(K8S_TIMESTAMP_RE);
        if (tsMatch) {
            timestamp = tsMatch[1];
            const parsedMs = Date.parse(timestamp);
            if (!Number.isNaN(parsedMs)) {
                timestampMs = parsedMs;
            }
            rest = tsMatch[2];
        }

        const prev = entries[entries.length - 1];
        if (isStackContinuation(rest, prev, inPythonTraceback)) {
            prev.stackLines.push(rest);
            if (prev.level === 'unknown') {
                prev.level = 'error';
            }
            continue;
        }

        inPythonTraceback = PYTHON_TRACEBACK_START_RE.test(rest.trim());

        const json = tryParseJsonObject(rest);
        let level: LogLevel = json ? extractJsonLevel(json) : 'unknown';
        if (level === 'unknown') {
            level = detectTextLevel(rest);
        }

        if (!timestamp && json) {
            const jsonTs = extractJsonTimestamp(json);
            if (jsonTs) {
                timestamp = jsonTs.iso;
                timestampMs = jsonTs.ms;
            }
        }

        entries.push({
            id: `log-${i + 1}`,
            kind: 'log',
            lineNumber: i + 1,
            raw,
            timestamp,
            timestampMs,
            podPrefix,
            message: rest,
            level,
            json,
            stackLines: [],
        });
    }

    return entries;
}

/**
 * Parses space-separated filter tokens supporting:
 * - Structured predicates: `level=error status>=500 service!=health msg~timeout`
 * - Plain-text includes: `3000`, `"port 3000"`
 * - Exclusions: `-health`, `-"quote-server"`
 */
export function parseFieldFilter(query: string): LogFilterToken[] {
    const trimmed = query.trim();
    if (!trimmed) {
        return [];
    }

    const tokens: LogFilterToken[] = [];
    const tokenRe =
        /([A-Za-z0-9_.-]+)(>=|<=|!=|=|>|<|~)(?:"([^"]*)"|'([^']*)'|([^\s]+))|-(?:"([^"]*)"|'([^']*)'|([^\s]+))|(?:"([^"]*)"|'([^']*)'|([^\s]+))/g;
    let match: RegExpExecArray | null;

    while ((match = tokenRe.exec(trimmed)) !== null) {
        if (match[1] !== undefined && match[2] !== undefined) {
            tokens.push({
                kind: 'field',
                key: match[1],
                op: match[2] as FieldOperator,
                value: match[3] ?? match[4] ?? match[5] ?? '',
            });
        } else if (match[6] !== undefined || match[7] !== undefined || match[8] !== undefined) {
            const val = match[6] ?? match[7] ?? match[8] ?? '';
            if (val.length > 0) {
                tokens.push({ kind: 'text', value: val, negate: true });
            }
        } else {
            const val = match[9] ?? match[10] ?? match[11] ?? '';
            if (val.length > 0) {
                tokens.push({ kind: 'text', value: val, negate: false });
            }
        }
    }

    return tokens;
}

function getNestedField(obj: Record<string, unknown>, path: string): unknown {
    if (path in obj) {
        return obj[path];
    }
    const segments = path.split('.');
    let curr: unknown = obj;
    for (const seg of segments) {
        if (!curr || typeof curr !== 'object' || Array.isArray(curr)) {
            return undefined;
        }
        curr = (curr as Record<string, unknown>)[seg];
    }
    return curr;
}

function extractLogfmtFields(message: string): Record<string, string> {
    const map: Record<string, string> = {};
    LOGFMT_PAIR_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = LOGFMT_PAIR_RE.exec(message)) !== null) {
        map[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
    }
    return map;
}

function resolveFieldValue(entry: ParsedLogEntry, key: string): unknown {
    if (entry.json) {
        const val = getNestedField(entry.json, key);
        if (val !== undefined) {
            return val;
        }
    }
    const lowerKey = key.toLowerCase();
    if (lowerKey === 'level' || lowerKey === 'lvl') {
        return entry.level;
    }
    if (lowerKey === 'pod' && entry.podPrefix) {
        return entry.podPrefix.slice(1, -1);
    }
    const logfmt = extractLogfmtFields(entry.message);
    if (key in logfmt) {
        return logfmt[key];
    }
    if (lowerKey === 'msg' || lowerKey === 'message') {
        return entry.message;
    }
    return undefined;
}

function evaluatePredicate(actual: unknown, op: FieldOperator, expected: string): boolean {
    if (actual === undefined || actual === null) {
        return op === '!=';
    }

    const actualStr = String(actual);
    const actualNum = Number(actualStr);
    const expectedNum = Number(expected);
    const bothNumeric =
        actualStr.trim() !== '' &&
        expected.trim() !== '' &&
        !Number.isNaN(actualNum) &&
        !Number.isNaN(expectedNum);

    switch (op) {
        case '=':
            return bothNumeric
                ? actualNum === expectedNum
                : actualStr.toLowerCase() === expected.toLowerCase();
        case '!=':
            return bothNumeric
                ? actualNum !== expectedNum
                : actualStr.toLowerCase() !== expected.toLowerCase();
        case '>':
            return bothNumeric ? actualNum > expectedNum : actualStr > expected;
        case '>=':
            return bothNumeric ? actualNum >= expectedNum : actualStr >= expected;
        case '<':
            return bothNumeric ? actualNum < expectedNum : actualStr < expected;
        case '<=':
            return bothNumeric ? actualNum <= expectedNum : actualStr <= expected;
        case '~':
            return actualStr.toLowerCase().includes(expected.toLowerCase());
    }
}

export function matchesFieldPredicates(
    entry: ParsedLogEntry,
    tokens: LogFilterToken[]
): boolean {
    if (tokens.length === 0) {
        return true;
    }
    let haystackLower: string | null = null;
    const getHaystack = () => {
        if (haystackLower === null) {
            const parts = [entry.podPrefix, entry.message, ...entry.stackLines].filter(Boolean);
            haystackLower = parts.join('\n').toLowerCase();
        }
        return haystackLower;
    };

    for (const token of tokens) {
        if (token.kind === 'field') {
            const val = resolveFieldValue(entry, token.key);
            if (!evaluatePredicate(val, token.op, token.value)) {
                return false;
            }
        } else {
            const found = getHaystack().includes(token.value.toLowerCase());
            if (token.negate ? found : !found) {
                return false;
            }
        }
    }
    return true;
}

export function escapeRegexLiteral(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildSearchMatcher(
    term: string,
    useRegex: boolean
): { regex: RegExp | null; error?: string } {
    const trimmed = term.trim();
    if (!trimmed) {
        return { regex: null };
    }
    try {
        const pattern = useRegex ? trimmed : escapeRegexLiteral(trimmed);
        return { regex: new RegExp(pattern, 'gi') };
    } catch (err) {
        return {
            regex: null,
            error: err instanceof Error ? err.message : 'Invalid regular expression',
        };
    }
}

/**
 * Interleaves Kubernetes events chronologically with parsed log entries when
 * timestamps are available; otherwise places events before the log lines.
 */
export function mergeLogsAndEvents(
    entries: ParsedLogEntry[],
    events: CorrelatedEventEntry[]
): LogTimelineItem[] {
    if (events.length === 0) {
        return entries;
    }

    const sortedEvents = [...events].sort((a, b) => a.timestampMs - b.timestampMs);
    const hasLogTimestamps = entries.some((e) => e.timestampMs !== undefined);
    if (!hasLogTimestamps) {
        return [...sortedEvents, ...entries];
    }

    const merged: LogTimelineItem[] = [];
    let evIdx = 0;

    for (const entry of entries) {
        if (entry.timestampMs !== undefined) {
            while (evIdx < sortedEvents.length && sortedEvents[evIdx].timestampMs <= entry.timestampMs) {
                merged.push(sortedEvents[evIdx]);
                evIdx++;
            }
        }
        merged.push(entry);
    }

    while (evIdx < sortedEvents.length) {
        merged.push(sortedEvents[evIdx]);
        evIdx++;
    }

    return merged;
}

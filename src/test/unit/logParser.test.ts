import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
    buildSearchMatcher,
    matchesFieldPredicates,
    mergeLogsAndEvents,
    parseFieldFilter,
    parseLogText,
    type CorrelatedEventEntry,
} from '../../../common/logParser';

describe('logParser', () => {
    it('extracts K8s timestamps, pod prefixes, levels, and JSON payloads', () => {
        const raw = [
            '[api-1/app] 2026-12-19T08:00:01.100Z INFO server listening on :8080',
            '2026-12-19T08:00:02.200Z {"level":50,"service":"payments","http":{"status":503},"msg":"db timeout"}',
            '2026-12-19T08:00:03.300Z WARN retrying connection attempt=2',
        ].join('\n');

        const entries = parseLogText(raw);
        assert.equal(entries.length, 3);

        assert.equal(entries[0].podPrefix, '[api-1/app]');
        assert.equal(entries[0].level, 'info');
        assert.equal(entries[0].timestamp, '2026-12-19T08:00:01.100Z');
        assert.equal(entries[0].message, 'INFO server listening on :8080');

        assert.equal(entries[1].level, 'error');
        assert.equal(entries[1].json?.service, 'payments');

        assert.equal(entries[2].level, 'warn');
    });

    it('folds JavaScript/Java and Python stack trace frames onto parent entries', () => {
        const raw = [
            '2026-12-19T08:00:01.000Z Error: connection refused',
            '2026-12-19T08:00:01.001Z     at connect (db.js:42:11)',
            '2026-12-19T08:00:01.002Z     at async main (index.js:10:5)',
            '2026-12-19T08:00:02.000Z Traceback (most recent call last):',
            '2026-12-19T08:00:02.001Z   File "app.py", line 12, in <module>',
            '2026-12-19T08:00:02.002Z     run()',
            '2026-12-19T08:00:03.000Z INFO recovered',
        ].join('\n');

        const entries = parseLogText(raw);
        assert.equal(entries.length, 3);
        assert.equal(entries[0].stackLines.length, 2);
        assert.equal(entries[0].level, 'error');
        assert.equal(entries[1].stackLines.length, 2);
        assert.equal(entries[2].message, 'INFO recovered');
        assert.equal(entries[2].stackLines.length, 0);
    });

    it('filters JSON and logfmt entries with numeric, string, nested, and substring predicates', () => {
        const raw = [
            '{"level":"error","service":"payments","http":{"status":503},"msg":"db timeout"}',
            '{"level":"info","service":"payments","http":{"status":200},"msg":"ok"}',
            'level=warn service=auth status=429 msg="rate limit exceeded"',
        ].join('\n');

        const entries = parseLogText(raw);
        const p1 = parseFieldFilter('level=error http.status>=500 msg~timeout');
        assert.equal(entries.filter((e) => matchesFieldPredicates(e, p1)).length, 1);

        const p2 = parseFieldFilter('service=auth status>=400 status<500');
        assert.equal(entries.filter((e) => matchesFieldPredicates(e, p2)).length, 1);

        const p3 = parseFieldFilter('service!=payments');
        assert.equal(entries.filter((e) => matchesFieldPredicates(e, p3)).length, 1);
    });

    it('filters plain-text logs with text tokens, quoted phrases, exclusions, and msg~', () => {
        const raw = [
            '2026-12-19T04:48:31.148659492Z > quote-server@1.0.0 start',
            '2026-12-19T04:48:31.148667524Z > node server.js',
            '2026-12-19T04:48:31.496720235Z Backend running on port 3000',
        ].join('\n');

        const entries = parseLogText(raw);

        assert.equal(
            entries.filter((e) => matchesFieldPredicates(e, parseFieldFilter('3000'))).length,
            1
        );
        assert.equal(
            entries.filter((e) => matchesFieldPredicates(e, parseFieldFilter('"port 3000"'))).length,
            1
        );
        assert.equal(
            entries.filter((e) => matchesFieldPredicates(e, parseFieldFilter('-quote-server'))).length,
            2
        );
        assert.equal(
            entries.filter((e) => matchesFieldPredicates(e, parseFieldFilter('msg~backend'))).length,
            1
        );
        assert.equal(
            entries.filter((e) => matchesFieldPredicates(e, parseFieldFilter('server -quote-server'))).length,
            1
        );
    });

    it('builds safe literal and regex search matchers', () => {
        const lit = buildSearchMatcher('foo[bar]', false);
        assert.equal(lit.error, undefined);
        assert.ok(lit.regex?.test('abc foo[bar] xyz'));

        const validRe = buildSearchMatcher('err.*50\\d', true);
        assert.equal(validRe.error, undefined);
        assert.ok(validRe.regex?.test('error status 503'));

        const invalidRe = buildSearchMatcher('[unclosed', true);
        assert.equal(invalidRe.regex, null);
        assert.ok(invalidRe.error);
    });

    it('interleaves correlated Kubernetes events chronologically with timestamped logs', () => {
        const logs = parseLogText(
            [
                '2026-12-19T08:00:01.000Z INFO booting',
                '2026-12-19T08:00:10.000Z ERROR crashed',
            ].join('\n')
        );

        const events: CorrelatedEventEntry[] = [
            {
                id: 'ev-1',
                kind: 'event',
                timestamp: '2026-12-19T08:00:05.000Z',
                timestampMs: Date.parse('2026-12-19T08:00:05.000Z'),
                eventType: 'Warning',
                reason: 'Unhealthy',
                message: 'Readiness probe failed',
            },
            {
                id: 'ev-2',
                kind: 'event',
                timestamp: '2026-12-19T08:00:12.000Z',
                timestampMs: Date.parse('2026-12-19T08:00:12.000Z'),
                eventType: 'Warning',
                reason: 'BackOff',
                message: 'Back-off restarting failed container',
            },
        ];

        const merged = mergeLogsAndEvents(logs, events);
        assert.deepEqual(
            merged.map((i) => i.kind),
            ['log', 'event', 'log', 'event']
        );
        assert.equal((merged[1] as CorrelatedEventEntry).reason, 'Unhealthy');
        assert.equal((merged[3] as CorrelatedEventEntry).reason, 'BackOff');
    });
});

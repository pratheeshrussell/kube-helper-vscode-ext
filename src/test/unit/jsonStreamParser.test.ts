import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { JsonStreamParser } from '../../support/jsonStreamParser';

describe('JsonStreamParser', () => {
    it('parses a single complete JSON object', () => {
        const parser = new JsonStreamParser();
        parser.append('{"kind":"Event","count":1}');
        const obj = parser.extractNext();
        assert.deepEqual(obj, { kind: 'Event', count: 1 });
        assert.equal(parser.extractNext(), null);
    });

    it('parses concatenated and pretty-printed multiline JSON objects', () => {
        const parser = new JsonStreamParser();
        parser.append('{\n  "a": 1,\n  "nested": {\n    "b": 2\n  }\n}\n{\n  "a": 2\n}');
        assert.deepEqual(parser.extractNext(), { a: 1, nested: { b: 2 } });
        assert.deepEqual(parser.extractNext(), { a: 2 });
        assert.equal(parser.extractNext(), null);
    });

    it('buffers partial chunks across reads', () => {
        const parser = new JsonStreamParser();
        parser.append('{"type":"ADDED","object":{"meta');
        assert.equal(parser.extractNext(), null);
        parser.append('data":{"name":"pod-1"}}}');
        assert.deepEqual(parser.extractNext(), {
            type: 'ADDED',
            object: { metadata: { name: 'pod-1' } },
        });
    });

    it('ignores braces and escaped quotes inside string values', () => {
        const parser = new JsonStreamParser();
        parser.append('{"message":"err { not } json \\" } \\" end","ok":true}');
        assert.deepEqual(parser.extractNext(), {
            message: 'err { not } json " } " end',
            ok: true,
        });
    });

    it('skips leading non-JSON text before the first brace', () => {
        const parser = new JsonStreamParser();
        parser.append('warning: something\n{"ok":1}');
        assert.deepEqual(parser.extractNext(), { ok: 1 });
    });

    it('skips malformed JSON and continues parsing subsequent objects', () => {
        const parser = new JsonStreamParser();
        parser.append('{bad json}{"good":true}');
        assert.equal(parser.extractNext(), null);
        assert.deepEqual(parser.extractNext(), { good: true });
    });
});

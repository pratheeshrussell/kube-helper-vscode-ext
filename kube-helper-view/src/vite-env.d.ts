/// <reference types="vite/client" />

declare const tsvscode: {
    postMessage(message: unknown): void;
    getState?(): unknown;
    setState?(state: unknown): void;
} | undefined;

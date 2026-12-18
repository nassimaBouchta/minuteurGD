// Minimal typing for Vite's import.meta.glob, used by purity.test.ts.
// (Core has no dependency on vite's own client types.)
interface ImportMeta {
  glob<T = unknown>(
    pattern: string | string[],
    options: { query: "?raw"; import: "default"; eager: true },
  ): Record<string, T>;
}

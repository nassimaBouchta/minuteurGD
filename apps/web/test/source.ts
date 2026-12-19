// Reads the web app's own files as text, for the guard tests.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** apps/web */
export const WEB_ROOT = fileURLToPath(new URL("..", import.meta.url));

export function readWebFile(path: string): string {
  return readFileSync(join(WEB_ROOT, path), "utf8");
}

/** Every file under `dir` (relative to apps/web) whose name ends with one of `extensions`, as [path, text]. */
export function webSources(dir: string, extensions: readonly string[]): [string, string][] {
  const out: [string, string][] = [];
  const walk = (abs: string) => {
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      const full = join(abs, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (extensions.some((ext) => entry.name.endsWith(ext))) {
        out.push([relative(WEB_ROOT, full).replaceAll("\\", "/"), readFileSync(full, "utf8")]);
      }
    }
  };
  walk(join(WEB_ROOT, dir));
  return out;
}

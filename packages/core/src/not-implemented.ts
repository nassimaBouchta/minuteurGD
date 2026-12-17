// Temporary: marks the milestone 1 API that is declared but not built yet.
// Deleted once every function is implemented.
export function notImplemented(name: string, ..._args: unknown[]): never {
  throw new Error(`${name} is not implemented yet`);
}

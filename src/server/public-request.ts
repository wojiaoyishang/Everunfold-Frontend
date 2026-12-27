import { AsyncLocalStorage } from "node:async_hooks";

// The HTTP listener, Next proxy and server components have separate module graphs.
// Share only the promises belonging to this particular incoming HTTP request.
type PublicReads = Map<string, Promise<unknown>>;
const key = Symbol.for("everunfold.public-request");
const host = globalThis as typeof globalThis & {
  [key]?: AsyncLocalStorage<PublicReads>;
};
const reads = (host[key] ??= new AsyncLocalStorage<PublicReads>());

export function withPublicRequest<T>(handle: () => T) {
  return reads.run(new Map(), handle);
}

export function publicReadOnce<T>(
  name: string,
  read: () => Promise<T>,
): Promise<T> {
  const current = reads.getStore();
  if (!current) return read();
  const pending = current.get(name);
  if (pending) return pending as Promise<T>;
  const promise = read();
  current.set(name, promise);
  return promise;
}

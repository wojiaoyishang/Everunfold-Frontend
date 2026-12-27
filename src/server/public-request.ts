import type { IncomingMessage, ServerResponse } from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";

// The HTTP listener, Next proxy and server components have separate module graphs.
// Share only the promises belonging to this particular incoming HTTP request.
type PublicReads = {
  reads: Map<string, Promise<unknown>>;
  http?: {
    request: IncomingMessage;
    response: ServerResponse;
    started: number;
  };
  version?: string;
  pageCache?: { site?: string; directory: string };
  skipCache?: boolean;
};
const key = Symbol.for("everunfold.public-request");
const host = globalThis as typeof globalThis & {
  [key]?: AsyncLocalStorage<PublicReads>;
};
const reads = (host[key] ??= new AsyncLocalStorage<PublicReads>());

export function currentPublicRequest() {
  return reads.getStore();
}

export function withPublicRequest<T>(
  handle: () => T,
  http?: PublicReads["http"],
) {
  return reads.run({ reads: new Map(), http }, handle);
}

export function publicReadOnce<T>(
  name: string,
  read: () => Promise<T>,
): Promise<T> {
  const current = reads.getStore()?.reads;
  if (!current) return read();
  const pending = current.get(name);
  if (pending) return pending as Promise<T>;
  const promise = read();
  current.set(name, promise);
  return promise;
}

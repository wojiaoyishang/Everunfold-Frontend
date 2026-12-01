import { AsyncLocalStorage } from "node:async_hooks";
import type { IncomingHttpHeaders } from "node:http";

export const originAssetsCookie = "everunfold_cdn_local=1";

export function prefersOriginAssets(headers: IncomingHttpHeaders) {
  return (
    headers.authorization !== undefined ||
    headers.cookie
      ?.split(";")
      .some((part) => part.trim() === originAssetsCookie)
  );
}

const key = Symbol.for("everunfold.assets.origin-request");
const host = globalThis as typeof globalThis & {
  [key]?: AsyncLocalStorage<boolean>;
};
const requests = (host[key] ??= new AsyncLocalStorage<boolean>());

export function withAssetRequest<T>(
  headers: IncomingHttpHeaders,
  run: () => T,
): T {
  return prefersOriginAssets(headers) ? requests.run(true, run) : run();
}

export function originAssetsRequested() {
  return requests.getStore() === true;
}

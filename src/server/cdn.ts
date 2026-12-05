import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import {
  extractStaticResource,
  originResourceUrl,
  type ResolveResource,
} from "@/core/assets/urls";
import {
  pluginAssetPrefix,
  validPluginAssetPath,
} from "@/core/plugins/asset-urls";
import { originAssetsCookie, prefersOriginAssets } from "./assets/request";

const sourcePrefix = "/_cdn/origin";
const noStore = { "Cache-Control": "no-store" };
const cors = { "Access-Control-Allow-Origin": "*" };

export function frontendCdn(
  root: string,
  read: () => Promise<ResolveResource>,
) {
  let validUntil = 0;
  let pending: Promise<ResolveResource> | undefined;
  function current() {
    if (!pending || Date.now() >= validUntil) {
      validUntil = Date.now() + 2_000;
      pending = read().catch(() => originResourceUrl);
    }
    return pending;
  }

  async function staticFile(path: string) {
    if (path.startsWith("/__plugins/assets/"))
      return /^\/__plugins\/assets\/[a-z][a-z0-9-]*\/[^/]+$/.test(path);
    // Missing assets can reach Next's page fallback. Only alias files on disk.
    const file = path.startsWith("/_next/static/")
      ? join(root, ".next", path.slice("/_next/".length))
      : join(root, "public", path.slice(1));
    return stat(file).then(
      (file) => file.isFile(),
      () => false,
    );
  }

  return async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== "GET" && request.method !== "HEAD") return false;
    const url = request.url ?? "/";
    if (request.method === "GET" && url === "/_cdn/local") {
      response.writeHead(302, {
        ...noStore,
        Location: "/admin",
        "Set-Cookie":
          originAssetsCookie + "; Path=/; Max-Age=1800; HttpOnly; SameSite=Lax",
      });
      response.end();
      return true;
    }

    const search = url.indexOf("?");
    const path = search < 0 ? url : url.slice(0, search);
    if (path.startsWith(sourcePrefix + "/")) {
      const source = path.slice(sourcePrefix.length);
      // A package stylesheet on the CDN can refer to a named file in assets/.
      const [pluginId, ...file] = source
        .slice(pluginAssetPrefix.length)
        .split("/");
      const pluginFile =
        source.startsWith(pluginAssetPrefix) &&
        /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(pluginId) &&
        validPluginAssetPath(file);
      if (
        !pluginFile &&
        (!extractStaticResource(source) || !(await staticFile(source)))
      ) {
        response.writeHead(404, noStore).end();
        return true;
      }
      request.url = source + (search < 0 ? "" : url.slice(search));
      response.setHeader("Access-Control-Allow-Origin", "*");
      return false;
    }

    if (
      search >= 0 ||
      prefersOriginAssets(request.headers) ||
      !extractStaticResource(path)
    )
      return false;
    const destination = (await current())(path);
    if (destination === path) return false;
    const target = new URL(destination);
    // A same-host theme prefix may already serve the canonical request path.
    if (
      (target.host === request.headers.host?.toLowerCase() &&
        target.pathname === path) ||
      !(await staticFile(path))
    )
      return false;
    response.writeHead(307, {
      ...noStore,
      ...cors,
      Location: destination,
    });
    response.end();
    return true;
  };
}

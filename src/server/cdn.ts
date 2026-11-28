import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { CdnFrontend } from "@/core/contracts/settings";

const sourcePrefix = "/_cdn/origin";
const localCookie = "everunfold_cdn_local=1";
const noStore = { "Cache-Control": "no-store" };
const cors = { "Access-Control-Allow-Origin": "*" };
const pathRoots = [
  "/_next/static/",
  "/__plugins/assets/",
  "/content-features/",
  "/themes/",
  "/reference/",
] as const;

function assetGroup(path: string): keyof CdnFrontend | undefined {
  if (
    !pathRoots.some((root) => path.startsWith(root)) ||
    !/^\/(?:[a-z0-9_@.~-]+\/)*[a-z0-9_@.~-]+$/i.test(path) ||
    path.split("/").some((part) => part === "." || part === "..")
  )
    return;
  if (/\.m?js$/i.test(path)) return "javascript";
  if (/\.css$/i.test(path)) return "css";
  if (/\.(?:woff2?|ttf|otf)$/i.test(path)) return "fonts";
  if (/\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i.test(path)) return "images";
}

export function frontendCdn(
  root: string,
  read: () => Promise<CdnFrontend | null>,
) {
  let validUntil = 0;
  let pending: Promise<CdnFrontend | null> | undefined;
  function current() {
    if (!pending || Date.now() >= validUntil) {
      validUntil = Date.now() + 2_000;
      pending = read().catch(() => null);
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
          localCookie + "; Path=/; Max-Age=1800; HttpOnly; SameSite=Lax",
      });
      response.end();
      return true;
    }

    const search = url.indexOf("?");
    const path = search < 0 ? url : url.slice(0, search);
    if (path.startsWith(sourcePrefix + "/")) {
      const source = path.slice(sourcePrefix.length);
      if (!assetGroup(source) || !(await staticFile(source))) {
        response.writeHead(404, noStore).end();
        return true;
      }
      request.url = source + (search < 0 ? "" : url.slice(search));
      response.setHeader("Access-Control-Allow-Origin", "*");
      return false;
    }

    const group = assetGroup(path);
    if (
      !group ||
      search >= 0 ||
      request.headers.authorization !== undefined ||
      request.headers.cookie
        ?.split(";")
        .some((part) => part.trim() === localCookie)
    )
      return false;
    const target = (await current())?.[group];
    if (
      !target ||
      !/^https:\/\/[a-z0-9.\-:\[\]]+(?:\/[a-z0-9._~-]+)*$/i.test(target) ||
      !(await staticFile(path))
    )
      return false;
    response.writeHead(307, {
      ...noStore,
      ...cors,
      Location: target + sourcePrefix + path,
    });
    response.end();
    return true;
  };
}

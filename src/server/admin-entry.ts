import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import { TLSSocket } from "node:tls";
import type { SiteBrand } from "../core/site/brand";
import { isAdminEntryPath } from "../core/admin/pathname";
import { adminEntryNodeIds, adminNodeId } from "../core/config/admin-entry";
import { markHTTPFailure } from "./http-access";
import {
  adminEntryBootstrap,
  retiredAdminEntryBootstrap,
} from "./admin-entry-bootstrap";

// A hop marker stops accidental proxy cycles. It never grants access to a route.
const hop = "x-everunfold-admin-hop";
const nodeHeader = "x-everunfold-admin-node";
// A read of another node's public catalog must bypass the tab-bound worker routes.
const nodeCatalogPath = "/__plugins/node-catalog";
const hopByHop = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

const requestHeaders = [
  "accept",
  "accept-encoding",
  "accept-language",
  "authorization",
  "cache-control",
  "content-encoding",
  "content-length",
  "content-type",
  "cookie",
  "if-match",
  "if-modified-since",
  "if-none-match",
  "if-range",
  "if-unmodified-since",
  "next-action",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-router-state-tree",
  "next-url",
  "origin",
  "purpose",
  "range",
  "referer",
  "rsc",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "sec-purpose",
  "user-agent",
  "x-deployment-id",
  "x-request-id",
];

function connectionFields(headers: http.IncomingHttpHeaders) {
  return (headers.connection ?? "")
    .toLowerCase()
    .split(",")
    .map((part) => part.trim());
}

function reject(
  res: ServerResponse,
  status: number,
  code: string,
  cause?: unknown,
) {
  if (res.destroyed || res.writableEnded) return;
  markHTTPFailure(res, code, cause);
  if (res.headersSent) return res.destroy();
  res
    .writeHead(status, {
      "cache-control": "private, no-store",
      "content-type": "application/json; charset=utf-8",
    })
    .end(
      JSON.stringify({
        error: code,
        ...(status === 421
          ? { message: "此入口不识别选择的前端节点，请检查后台节点配置。" }
          : status === 409
            ? { message: "请重新打开后台以确认本标签页的节点。" }
            : status === 508
              ? { message: "后台入口转发形成循环，请检查节点的上游设置。" }
              : status >= 500
                ? { message: "暂时无法连接后台入口节点，请稍后重试。" }
                : {}),
      }),
    );
}

function localAlias(path: string) {
  if (path === nodeCatalogPath) return "/__plugins/catalog";
  if (path.startsWith("/__plugins/admin/public/"))
    return path.replace("/__plugins/admin/public/", "/__plugins/");
  return path.replace(
    /^\/__plugins\/admin\/(?:files|plugin-assets)\//,
    "/plugin-assets/",
  );
}

function routeKind(path: string) {
  if (path === nodeCatalogPath) return "node-catalog";
  if (
    isAdminEntryPath(path) &&
    !/^\/admin\/settings\/real-ip\/diagnostics\/?$/.test(path)
  )
    return "document";
  if (
    /^\/__plugins\/admin\/(?:catalog\/?$|assets\/|public\/(?:catalog\/?$|assets\/)|(?:files|plugin-assets)\/)/.test(
      path,
    )
  )
    return "admin-asset";
  if (
    /^\/(?:_next\/static|themes|content-features|reference|plugin-assets|__plugins\/assets)\//.test(
      path,
    ) ||
    path === "/_next/image" ||
    /^\/__plugins\/(?:node-identity|catalog)\/?$/.test(path)
  )
    return "public-asset";
  return null;
}

const routingParam = "__ew_node",
  boundParam = "__ew_bound";
function routeQuery(query: string) {
  const params = new URLSearchParams(query);
  const targets = params.getAll(routingParam);
  const flags = params.getAll(boundParam);
  // Keep application parameters byte-for-byte, including escapes in editor URLs.
  const remaining =
    !targets.length && !flags.length
      ? query
      : query
          .split("&")
          .filter((pair) => {
            const key = new URLSearchParams(pair).keys().next().value;
            return key !== routingParam && key !== boundParam;
          })
          .join("&");
  return {
    node: targets[0],
    bound: flags.length === 1,
    valid:
      targets.length <= 1 &&
      (!targets.length || adminNodeId.test(targets[0])) &&
      (!flags.length ||
        (flags.length === 1 && flags[0] === "1" && targets.length === 1)),
    suffix: remaining ? "?" + remaining : "",
  };
}

/** An HTTP redirect can run before the selected application has ever mounted in this tab. */
function preserveRedirectNode(
  req: IncomingMessage,
  res: ServerResponse,
  node: string,
) {
  const protocol =
    req.headers["x-forwarded-proto"] === "https" ||
    req.socket instanceof TLSSocket
      ? "https:"
      : "http:";
  const base = URL.parse(req.url ?? "/", protocol + "//" + req.headers.host);
  if (!base) return;
  const set = res.setHeader;
  res.setHeader = function (name, value) {
    if (name.toLowerCase() === "location" && typeof value === "string") {
      const to = URL.parse(value, base);
      if (to?.origin === base.origin && routeKind(to.pathname) === "document") {
        const { suffix } = routeQuery(to.search.slice(1));
        value =
          to.pathname +
          suffix +
          (suffix ? "&" : "?") +
          routingParam +
          "=" +
          node +
          to.hash;
      }
    }
    return set.call(this, name, value);
  };
}

export function adminEntry(
  local: string,
  peers: ReadonlyMap<string, URL>,
  bootstrap: typeof adminEntryBootstrap = adminEntryBootstrap,
  readBrand?: () => Promise<SiteBrand | null>,
) {
  const trusted = adminEntryNodeIds(local, peers);
  function forward(
    req: IncomingMessage,
    res: ServerResponse,
    upstream: URL,
    targetNode: string,
  ) {
    if (req.headers[hop] !== undefined)
      return reject(res, 508, "admin_entry_routing_loop");
    const host = req.headers.host;
    if (!host) return reject(res, 400, "admin_entry_host_required");
    const protocol = req.headers["x-forwarded-proto"];
    const headers: http.OutgoingHttpHeaders = {
      host,
      "x-forwarded-host": host,
      "x-forwarded-proto":
        protocol === "https" || protocol === "http"
          ? protocol
          : req.socket instanceof TLSSocket
            ? "https"
            : "http",
      [hop]: "1",
    };
    const skip = connectionFields(req.headers);
    for (const key of requestHeaders) {
      if (!skip.includes(key) && req.headers[key] !== undefined)
        headers[key] = req.headers[key];
    }
    const wire = upstream.protocol === "https:" ? https : http;
    const outgoing = wire.request(
      upstream,
      {
        path: req.url,
        method: req.method,
        headers,
      },
      (reply) => {
        // An out-of-date process or an incorrect peer binding must never supply another node's document.
        if (reply.headers[nodeHeader] !== targetNode) {
          reply.resume();
          return reject(res, 502, "admin_entry_identity_mismatch");
        }
        const result = { ...reply.headers };
        for (const name of [
          ...hopByHop,
          ...connectionFields(reply.headers),
          hop,
        ])
          delete result[name];
        res.writeHead(reply.statusCode ?? 502, result);
        reply.on("error", (error) =>
          reject(res, 502, "admin_entry_interrupted", error),
        );
        reply.pipe(res);
      },
    );
    const connectDeadline = setTimeout(() => {
      reject(res, 504, "admin_entry_connect_timeout");
      outgoing.destroy();
    }, 10000).unref();
    outgoing.once("socket", (socket) => {
      if (socket.connecting)
        socket.once(
          upstream.protocol === "https:" ? "secureConnect" : "connect",
          () => clearTimeout(connectDeadline),
        );
      else clearTimeout(connectDeadline);
    });
    outgoing.once("close", () => clearTimeout(connectDeadline));
    outgoing.setTimeout(30000, () => {
      reject(res, 504, "admin_entry_timeout");
      outgoing.destroy();
    });
    outgoing.on("error", (error) =>
      reject(res, 502, "admin_entry_unavailable", error),
    );
    res.once("close", () => outgoing.destroy());
    req.once("error", () => outgoing.destroy());
    req.pipe(outgoing);
  }

  function handle(req: IncomingMessage, res: ServerResponse) {
    const target = req.url ?? "/";
    const path = target.split("?", 1)[0];
    const scoped = routeKind(path);
    if (scoped === "public-asset" && !target.includes("?")) return false;
    if (!scoped && !/[%\\]|\/\/|\/\.{1,2}(?:\/|$)/.test(path)) return false;
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      if (!scoped) return false;
      reject(res, 400, "admin_entry_invalid_path");
      return true;
    }
    if (!scoped) {
      // Next and an ingress can normalize paths differently. Reject alternate spellings
      // of a managed path before any downstream rewrite can select another node.
      const canonical = URL.parse(
        "http://local.invalid" + decoded.replace(/[\\/]+/g, "/"),
      );
      if (!routeKind(decoded) && !(canonical && routeKind(canonical.pathname)))
        return false;
      reject(res, 400, "admin_entry_invalid_path");
      return true;
    }
    if (
      /[\\%?#]|\/\/|\/(?:\.|\.\.)(?:\/|$)/.test(decoded) ||
      /%2f/i.test(path) ||
      Array.from(decoded).some(
        (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
      )
    ) {
      reject(res, 400, "admin_entry_invalid_path");
      return true;
    }
    if (routeKind(decoded) !== scoped) {
      reject(res, 400, "admin_entry_invalid_path");
      return true;
    }
    const doc = scoped === "document";
    const nodeCatalog = scoped === "node-catalog";
    const query = target.slice(path.length + 1);
    const { node, bound, valid, suffix } = routeQuery(query);
    if (!valid) {
      reject(res, 400, "admin_entry_invalid_node");
      return true;
    }
    const read = req.method === "GET" || req.method === "HEAD";
    if (
      !doc &&
      !read &&
      (nodeCatalog || node || path.startsWith("/__plugins/admin/"))
    ) {
      res.setHeader("allow", "GET, HEAD");
      reject(res, 405, "admin_entry_method_not_allowed");
      return true;
    }
    const retire =
      doc &&
      read &&
      !req.headers.rsc &&
      !trusted.length &&
      !!node &&
      !req.headers[hop];
    const initialize = trusted.length > 0 && !bound;
    const unknown = !!node && !retire && node !== local && !peers.has(node);
    const showUnknown =
      unknown &&
      doc &&
      read &&
      !req.headers.rsc &&
      req.headers.accept?.includes("text/html");
    if (unknown && !showUnknown) {
      reject(res, 421, "admin_entry_node_unknown");
      return true;
    }
    if (
      doc &&
      read &&
      !req.headers.rsc &&
      (initialize || retire || showUnknown)
    ) {
      if (showUnknown) markHTTPFailure(res, "admin_entry_node_unknown");
      const sendPage = (brand: SiteBrand | null) => {
        if (res.destroyed) return;
        res.writeHead(showUnknown ? 421 : 200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store",
          "referrer-policy": "same-origin",
          "x-content-type-options": "nosniff",
          "x-robots-tag": "noindex, nofollow",
        });
        if (req.method === "HEAD") res.end();
        else
          res.end(
            retire
              ? retiredAdminEntryBootstrap(brand)
              : bootstrap(local, trusted, brand),
          );
      };
      if (readBrand && req.method !== "HEAD") {
        void readBrand().then(sendPage, () => sendPage(null));
      } else sendPage(null);
      return true;
    }
    if (
      !node &&
      (nodeCatalog ||
        (trusted.length && (doc || path.startsWith("/__plugins/admin/"))))
    ) {
      reject(res, 409, "admin_entry_node_required");
      return true;
    }
    if (node && path === "/_next/image") {
      const value = new URLSearchParams(query).get("url") ?? "";
      const image = URL.parse(value, "http://asset.invalid");
      if (
        !image ||
        image.origin !== "http://asset.invalid" ||
        !value.startsWith("/") ||
        !/^\/(?:_next\/static|themes|content-features|reference|plugin-assets|__plugins\/(?:admin\/)?assets|media|uploads)\//.test(
          image.pathname,
        ) ||
        /[\\%]|\/\//.test(image.pathname)
      ) {
        reject(res, 400, "admin_entry_invalid_image");
        return true;
      }
    }
    if (node && node !== local) {
      forward(req, res, peers.get(node)!, node);
      return true;
    }
    if (node) {
      res.setHeader(nodeHeader, local);
      if (doc) preserveRedirectNode(req, res, node);
    }
    req.url = localAlias(path) + suffix;
    return false;
  }
  return { handle };
}

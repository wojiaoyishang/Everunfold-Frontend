import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import { TLSSocket } from "node:tls";
import { isAdminEntryPath } from "../core/admin/pathname";
import { markHTTPFailure } from "./http-access";

// A hop marker stops accidental proxy cycles. It never grants access to a route.
const hop = "x-everunfold-admin-hop";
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

function configuredOrigin(value?: string) {
  if (value === undefined || value === "") return null;
  const url = URL.parse(value);
  if (!url || !/^https?:\/\/[^/?#\\\s@]+\/?$/i.test(value)) {
    throw new Error("ADMIN_ENTRY_UPSTREAM 必须是完整的 HTTP(S) 内部源站地址");
  }
  return url;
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
        ...(status === 508
          ? { message: "后台入口转发形成循环，请检查节点的上游设置。" }
          : status >= 500
            ? { message: "暂时无法连接后台入口节点，请稍后重试。" }
            : {}),
      }),
    );
}

function entryPath(path: string) {
  return (
    /^\/admin(?:\/|$)/.test(path) ||
    /^\/__plugins\/admin\/(?:catalog\/?$|assets\/|public\/(?:catalog\/?$|assets\/)|(?:files|plugin-assets)\/)/.test(
      path,
    )
  );
}

function localAlias(path: string) {
  if (path.startsWith("/__plugins/admin/public/"))
    return path.replace("/__plugins/admin/public/", "/__plugins/");
  return path.replace(
    /^\/__plugins\/admin\/(?:files|plugin-assets)\//,
    "/plugin-assets/",
  );
}

export function adminEntry(address?: string) {
  const upstream = configuredOrigin(address);
  function forward(req: IncomingMessage, res: ServerResponse) {
    if (!upstream) throw new Error("未配置后台入口");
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
    const scoped = entryPath(path);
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
      if (!entryPath(decoded) && !(canonical && entryPath(canonical.pathname)))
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
    if (
      (decoded.startsWith("/admin/") && !isAdminEntryPath(decoded)) ||
      /^\/admin\/settings\/real-ip\/diagnostics\/?$/.test(decoded)
    )
      return false;
    if (
      path.startsWith("/__plugins/") &&
      !["GET", "HEAD"].includes(req.method ?? "")
    ) {
      res.setHeader("allow", "GET, HEAD");
      reject(res, 405, "admin_entry_method_not_allowed");
      return true;
    }
    if (upstream) {
      forward(req, res);
      return true;
    }
    req.url = localAlias(path) + target.slice(path.length);
    return false;
  }
  return { configured: !!upstream, handle, forward };
}

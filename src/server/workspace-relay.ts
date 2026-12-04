import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import type { Duplex } from "node:stream";
import { mediaUploadIdleMs } from "../core/media/upload-timing";
import { clearRequestBodyDeadline } from "./http";
import { markHTTPFailure, observeWorkspaceUpload } from "./http-access";

const prefix = "/__workspace/";
const token = /^[\w-]{43}$/;
const allowed = [
  "accept",
  "accept-language",
  "content-type",
  "content-length",
  "range",
  "if-none-match",
  "if-modified-since",
  "if-range",
  "next-action",
  "rsc",
  "next-router-state-tree",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-url",
  "x-csrf-token",
  "x-site-locale",
  "x-site-ui-locale",
  "x-everunfold-navigation",
  "x-everunfold-read-receipt",
  "x-request-id",
  "x-workspace-ticket",
  "x-workspace-session",
  "x-workspace-assets",
];
const privateHeaders = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow",
};
const dataPolicy = "sandbox; default-src 'none'; frame-ancestors 'none'";

function entry(req: IncomingMessage): string | null {
  const source =
    req.headers.origin === "null"
      ? req.headers["x-workspace-entry"]
      : req.headers.origin;
  if (typeof source !== "string") return null;
  try {
    const url = new URL(source);
    return url.origin === source &&
      /^https?:$/.test(url.protocol) &&
      url.host === req.headers.host?.toLowerCase()
      ? source
      : null;
  } catch {
    return null;
  }
}

export function workspaceRelay(backend: string, bootstrap: Buffer) {
  const upstream = new URL(backend);
  const mount = upstream.pathname.replace(/\/+$/, "");
  const wire = upstream.protocol === "https:" ? https : http;
  return {
    handle(req: IncomingMessage, res: ServerResponse): boolean {
      const path = req.url ?? "/";
      if (!path.startsWith("/") || path.startsWith("//")) return false;
      let url: URL;
      try {
        url = new URL(path, "http://local.invalid");
      } catch {
        res.writeHead(400, privateHeaders).end();
        return true;
      }
      if (url.pathname === prefix + "frame.js" && req.method === "GET") {
        res
          .writeHead(200, {
            ...privateHeaders,
            "content-type": "text/javascript; charset=utf-8",
          })
          .end(bootstrap);
        return true;
      }
      if (
        /^[\w-]{36}$/.test(url.searchParams.get("__ew_frame") ?? "") &&
        req.method === "GET" &&
        !/^\/(?:internal|_nodes|admin\/_nodes|__workspace|v1|ws|health|metrics|logs)(?:\/|$)/.test(
          url.pathname,
        )
      ) {
        // This document never contains node content or credentials. Its sandbox is also
        // enforced by the response when someone opens its URL outside the entry iframe.
        res
          .writeHead(200, {
            ...privateHeaders,
            "content-type": "text/html; charset=utf-8",
            "content-security-policy":
              "sandbox allow-scripts allow-forms allow-downloads allow-popups; object-src 'none'; base-uri 'none'",
          })
          .end(
            '<!doctype html><meta charset="utf-8"><script src="/__workspace/frame.js"></script>',
          );
        return true;
      }
      if (!url.pathname.startsWith(prefix)) return false;
      const asset = /^\/__workspace\/assets\/[\w-]{43}\//.test(url.pathname);
      const origin = entry(req);
      const opaque = req.headers.origin === "null";
      const open = url.pathname === prefix + "open";
      const dest = req.headers["sec-fetch-dest"];
      const deny = () => {
        markHTTPFailure(res, "workspace_forbidden");
        res.writeHead(403, privateHeaders).end();
        return true;
      };
      if (
        req.headers["service-worker"] ||
        (dest &&
          [
            "document",
            "iframe",
            "worker",
            "sharedworker",
            "serviceworker",
          ].includes(String(dest)))
      )
        return deny();
      if (opaque || asset) {
        res.setHeader("access-control-allow-origin", "null");
        res.setHeader(
          "access-control-expose-headers",
          "content-type,content-disposition,location,etag,x-action-redirect,x-request-id",
        );
        if (req.method === "OPTIONS" && !open) {
          res
            .writeHead(204, {
              ...privateHeaders,
              "access-control-allow-methods":
                "GET, HEAD, POST, PATCH, PUT, DELETE",
              "access-control-allow-headers": [
                ...allowed,
                "x-workspace-entry",
              ].join(", "),
            })
            .end();
          return true;
        }
      }
      if ((!asset && !origin) || (open && opaque)) return deny();
      if (
        !asset &&
        !open &&
        url.pathname !== prefix + "renew" &&
        !url.pathname.startsWith(prefix + "request/")
      )
        return deny();
      const headers: http.OutgoingHttpHeaders = {};
      for (const key of allowed)
        if (req.headers[key] !== undefined) headers[key] = req.headers[key];
      if (origin) headers.origin = origin;
      const mediaRoute =
        url.pathname === prefix + "request/v1/admin/media/upload" &&
        token.test(String(req.headers["x-workspace-session"] ?? ""));
      const upload =
        mediaRoute &&
        req.method === "POST" &&
        req.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase() ===
          "application/octet-stream";
      // The data observer must not start consuming bytes before pipe has attached.
      if (upload) req.pause();
      const progress =
        upload || (mediaRoute && req.method === "GET")
          ? observeWorkspaceUpload(req, res, url.searchParams.get("upload_id"))
          : undefined;
      const outgoing = wire.request(
        upstream,
        { path: mount + path, method: req.method, headers },
        (reply) => {
          stopIncompleteUpload();
          const safe = {
            ...reply.headers,
            ...privateHeaders,
            "content-security-policy": dataPolicy,
          };
          for (const key of [
            "set-cookie",
            "connection",
            "transfer-encoding",
            "link",
            "access-control-allow-origin",
            "access-control-allow-credentials",
          ])
            delete (safe as http.OutgoingHttpHeaders)[key];
          if (progress && opaque) delete safe["access-control-expose-headers"];
          // Never let fetch follow an upstream redirect outside the authenticated relay.
          if (reply.headers.location) {
            const next = origin
              ? URL.parse(reply.headers.location, origin)
              : null;
            delete safe.location;
            delete safe["content-length"];
            delete safe["content-encoding"];
            if (next && next.origin === origin) {
              res.setHeader(
                "x-workspace-location",
                next.pathname + next.search + next.hash,
              );
              res.setHeader(
                "access-control-expose-headers",
                "x-workspace-location",
              );
              res.writeHead(200, safe).end();
            } else {
              markHTTPFailure(res, "workspace_redirect_rejected");
              res.writeHead(502, safe).end();
            }
            reply.resume();
            return;
          }
          res.writeHead(reply.statusCode ?? 502, safe);
          reply
            .on("error", (error) => {
              markHTTPFailure(res, "workspace_upstream_interrupted", error);
              res.destroy();
            })
            .pipe(res);
        },
      );
      function stopIncompleteUpload() {
        if (!upload || req.complete) return;
        req.unpipe(outgoing);
        req.pause();
        // Flush the upstream error to the browser before closing its incomplete request.
        if (!res.headersSent) res.setHeader("connection", "close");
      }
      if (upload) {
        // Send the lease immediately so the backend can reject an expired grant before reading bytes.
        // The listener's absolute requestTimeout still bounds the entire incoming body.
        clearRequestBodyDeadline(req);
        outgoing.flushHeaders();
      }
      outgoing.setTimeout(upload ? mediaUploadIdleMs : 30000, () => {
        if (upload) {
          stopIncompleteUpload();
          const receiving = progress?.upload_phase === "receiving";
          markHTTPFailure(
            res,
            receiving
              ? "workspace_upload_receive_timeout"
              : "workspace_upload_receipt_timeout",
          );
          if (!res.headersSent)
            res
              .writeHead(receiving ? 408 : 504, {
                ...privateHeaders,
                connection: "close",
              })
              .end();
          else res.destroy();
        }
        outgoing.destroy();
      });
      outgoing.on("error", (error) => {
        if (res.writableEnded || res.destroyed) return;
        stopIncompleteUpload();
        markHTTPFailure(res, "workspace_upstream_unavailable", error);
        if (!res.headersSent) res.writeHead(502, privateHeaders).end();
        else res.destroy();
      });
      req.once("error", () => outgoing.destroy());
      res.once("close", () => {
        outgoing.destroy();
        if (upload && !req.complete) req.destroy();
      });
      req.pipe(outgoing);
      return true;
    },
    upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
      const path = req.url ?? "";
      if (!path.startsWith(prefix)) return false;
      const [protocol, session, encoded, extra] = String(
        req.headers["sec-websocket-protocol"] ?? "",
      ).split(".");
      let origin = "";
      try {
        origin = Buffer.from(encoded ?? "", "base64url").toString();
      } catch {}
      req.headers["x-workspace-entry"] = origin;
      if (
        !/^\/__workspace\/request\/ws\/v1\/collab\/[a-f0-9-]{36}$/i.test(
          path,
        ) ||
        req.headers.origin !== "null" ||
        entry(req) !== origin ||
        !origin ||
        protocol !== "ew2" ||
        extra !== undefined ||
        !token.test(session ?? "")
      ) {
        socket.destroy();
        return true;
      }
      const outgoing = wire.request(upstream, {
        path: mount + path,
        headers: {
          origin,
          "x-workspace-session": session,
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": req.headers["sec-websocket-key"],
        },
      });
      const timeout = setTimeout(() => outgoing.destroy(), 30000);
      socket.on("close", () => outgoing.destroy());
      outgoing.on("close", () => clearTimeout(timeout));
      outgoing.on("upgrade", (response, peer, rest) => {
        clearTimeout(timeout);
        socket.write(
          "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " +
            response.headers["sec-websocket-accept"] +
            "\r\nSec-WebSocket-Protocol: " +
            req.headers["sec-websocket-protocol"] +
            "\r\n\r\n",
        );
        if (head.length) peer.write(head);
        if (rest.length) socket.write(rest);
        socket.on("error", () => peer.destroy());
        peer.on("error", () => socket.destroy());
        socket.on("close", () => peer.destroy());
        peer.on("close", () => socket.destroy());
        socket.pipe(peer).pipe(socket);
      });
      outgoing.on("response", (r) => {
        r.resume();
        socket.destroy();
      });
      outgoing.on("error", () => socket.destroy());
      outgoing.end();
      return true;
    },
  };
}

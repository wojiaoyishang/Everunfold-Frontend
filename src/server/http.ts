import type { IncomingMessage, ServerResponse } from "node:http";
import { collectCspReport } from "./csp-report";
import { withPublicRequest } from "./public-request";
import { withAssetRequest } from "./assets/request";
import { markHTTPFailure } from "./http-access";
import { withNodeRequestPeer } from "./nodes/request-peer";
import { syncFailure } from "./sync-diagnostics";

type Handler = (request: IncomingMessage, response: ServerResponse) => unknown;

const bodyDeadlines = new WeakMap<IncomingMessage, NodeJS.Timeout>();
export function limitRequestBody(
  request: IncomingMessage,
  milliseconds = 10000,
) {
  if (request.complete) return;
  const timer = setTimeout(() => {
    if (!request.complete) request.destroy();
  }, milliseconds);
  bodyDeadlines.set(request, timer.unref());
  request.once("close", () => clearRequestBodyDeadline(request));
}
export function clearRequestBodyDeadline(request: IncomingMessage) {
  clearTimeout(bodyDeadlines.get(request));
  bodyDeadlines.delete(request);
}

function publicRead(request: IncomingMessage, pathname: string): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (
    /^\/(?:_|admin(?:\/|$)|account(?:\/|$)|login(?:\/|$)|health(?:\/|$))/.test(
      pathname,
    )
  )
    return false;
  return (
    pathname === "/" ||
    request.headers.rsc === "1" ||
    request.headers.accept?.includes("text/html") === true ||
    ["/feed.xml", "/atom.xml", "/sitemap.xml"].includes(pathname)
  );
}

/** Reserve every internal path before Next.js sees or rewrites the request. */
export function frontendHandler(
  web: Handler,
  internal: Handler,
  onVisit?: () => void,
  cdn?: (
    request: IncomingMessage,
    response: ServerResponse,
  ) => Promise<boolean>,
  plugin?: (
    request: IncomingMessage,
    response: ServerResponse,
  ) => Promise<boolean>,
) {
  return async (
    request: IncomingMessage,
    response: ServerResponse,
    originOnly = false,
  ) => {
    try {
      if (plugin && (await plugin(request, response))) return;
      if (!originOnly && cdn && (await cdn(request, response))) return;
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      if (path === "/__diagnostics/csp") {
        limitRequestBody(request, 3000);
        await collectCspReport(request, response);
        return;
      }
      if (path === "/internal" || path.startsWith("/internal/"))
        await internal(request, response);
      else {
        if (onVisit && publicRead(request, path)) onVisit();
        await withAssetRequest(request.headers, () =>
          withNodeRequestPeer(request, () =>
            withPublicRequest(
              () => web(request, response),
              originOnly
                ? undefined
                : { request, response, started: performance.now() },
            ),
          ),
        );
      }
    } catch (error) {
      markHTTPFailure(response, "frontend_unavailable", error);
      if (request.url?.startsWith("/internal"))
        syncFailure(
          {
            direction: "backend_to_frontend",
            operation: "internal request",
            peer: request.socket.remoteAddress,
            status: 503,
          },
          "frontend_unavailable",
          error,
        );
      if (response.headersSent) response.destroy();
      else {
        response.writeHead(503, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        response.end(JSON.stringify({ error: "frontend_unavailable" }));
      }
    }
  };
}

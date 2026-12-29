import { isPublicArticle } from "@/core/content/cover";
import type { Content } from "@/core/content/types";
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { currentPublicRequest } from "../public-request";
import { runtimeLogger } from "../runtime-log";
import { localPageCache, maxPageBytes } from "./control";

export function documentLifetime(
  base: string,
  content: Content | undefined,
  term: boolean,
) {
  if (content) return isPublicArticle(content) && !content.opens_at ? 600 : 0;
  if (term) return 600;
  if (base === "/") return 60;
  return /^\/(?:archives|categories|tags|article|glossary|(?:category|tag)\/[^/]+)$/.test(
    base,
  )
    ? 300
    : 0;
}

export function anonymousDocument(
  req: IncomingMessage,
  site: string | undefined,
  path: string,
  article = false,
) {
  const h = req.headers;
  if (
    !site ||
    req.method !== "GET" ||
    !path.startsWith("/") ||
    path.startsWith("/_") ||
    req.url !== path ||
    path.length > 2048 ||
    /[?#\\]|\/\//.test(path) ||
    /^\/(?:content-features|login|account|admin|api|internal|v1|health|uploads|media)(?:\/|$)/i.test(
      path,
    )
  )
    return false;
  const host = new URL(site).host;
  if (
    h.host?.toLowerCase() !== host ||
    (h["x-forwarded-host"] && h["x-forwarded-host"] !== host) ||
    !h.accept?.includes("text/html") ||
    /bot\b|crawler|spider|facebookexternalhit|slurp/i.test(
      h["user-agent"] ?? "",
    ) ||
    (h["sec-fetch-dest"] && h["sec-fetch-dest"] !== "document")
  )
    return false;
  const revalidate = article && !!h["if-none-match"];
  const control = h["cache-control"] ?? "";
  if (
    /no-cache|no-store/i.test(control) ||
    h.pragma ||
    (!revalidate && /max-age=0/i.test(control))
  )
    return false;
  return !Object.keys(h).some((name) => {
    if (revalidate && name === "if-none-match") return false;
    return /^(cookie$|authorization$|proxy-authorization$|range$|if-|rsc$|next-|purpose$|sec-purpose$|x-nextjs-|x-middleware-|x-everunfold-|x-matched-path$|x-now-route-matches$|content-security-policy)/.test(
      name,
    );
  });
}

// Tee only the uncompressed app stream. Never hold up the first byte, replay
// cookies, or persist a partial/error document after a client disconnect.
export function captureDocument(
  res: ServerResponse,
  save: (html: string, link?: string) => void,
) {
  const chunks: Buffer[] = [];
  let size = 0;
  function collect(value: unknown, encoding: unknown) {
    if (size > maxPageBytes || value == null || typeof value === "function")
      return;
    if (typeof value !== "string" && !(value instanceof Uint8Array)) {
      size = maxPageBytes + 1;
      return;
    }
    size +=
      typeof value === "string" ? Buffer.byteLength(value) : value.byteLength;
    if (size > maxPageBytes) {
      chunks.length = 0;
      return;
    }
    chunks.push(
      typeof value === "string"
        ? Buffer.from(
            value,
            typeof encoding === "string" && Buffer.isEncoding(encoding)
              ? encoding
              : "utf8",
          )
        : Buffer.from(value),
    );
  }
  const tap: ProxyHandler<typeof res.write | typeof res.end>["apply"] = (
    target,
    self,
    args,
  ) => {
    collect(args[0], args[1]);
    return Reflect.apply(target, self, args);
  };
  res.write = new Proxy<typeof res.write>(res.write, { apply: tap });
  res.end = new Proxy<typeof res.end>(res.end, { apply: tap });
  res.once("finish", () => {
    if (
      res.statusCode !== 200 ||
      size === 0 ||
      size > maxPageBytes ||
      !/^text\/html\b/i.test(String(res.getHeader("content-type"))) ||
      [
        "set-cookie",
        "location",
        "content-security-policy",
        "www-authenticate",
      ].some((name) => res.hasHeader(name))
    )
      return;
    const html = Buffer.concat(chunks).toString("utf8");
    if (
      !/^<!doctype html>/i.test(html) ||
      !html.trimEnd().endsWith("</html>") ||
      !html.includes('data-page-ready="true"') ||
      html.includes('id="__next_error__"') ||
      html.includes("<!--$!-->") ||
      html.includes("$RX(")
    )
      return;
    const link = res.getHeader("link");
    save(html, typeof link === "string" ? link : undefined);
  });
}

type Page = {
  site?: string;
  directory: string;
  path: string;
  locale: string;
  ttl: number;
  article?: boolean;
  variant?: unknown;
};

export async function cachedDocument(page: Page, headers: Headers) {
  const scope = currentPublicRequest();
  if (!scope?.http || process.env.NODE_ENV !== "production") return;
  const { request, response, started } = scope.http;
  const status = "X-Everunfold-Page-Cache";
  headers.set(status, "BYPASS");
  if (
    !page.ttl ||
    request.method !== "GET" ||
    !request.headers.accept?.includes("text/html")
  )
    return;
  const cache = await localPageCache(page.directory).catch(() => null);
  if (!cache) return;
  if (
    !cache.enabled ||
    !scope.version ||
    scope.skipCache ||
    !anonymousDocument(request, page.site, page.path, page.article)
  ) {
    cache.bypasses++;
    return;
  }
  response.once("finish", () => {
    const duration = Math.round(performance.now() - started);
    if (duration < 1000) return;
    cache.slow++;
    runtimeLogger.warn("public_page_slow", "匿名页面响应超过一秒", {
      duration_ms: duration,
      status: response.statusCode,
      cache: headers.get(status),
    });
  });
  const version = scope.version;
  cache.useVersion(version);
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        scope.version,
        page.path,
        page.locale,
        page.variant,
        request.headers["x-forwarded-proto"],
      ]),
    )
    .digest("hex");
  const entry = cache.read(key);
  if (entry) {
    headers.set(status, "HIT");
    headers.set("Cache-Control", "private, no-store");
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set(
      "Vary",
      "RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Accept-Encoding",
    );
    if (entry.link) headers.set("Link", entry.link);
    if (page.article) {
      // The verified snapshot and the complete cached HTML must both still exist.
      headers.append("Vary", "Cookie, Authorization, Accept");
      headers.set("Cache-Control", "private, no-cache, must-revalidate");
      headers.set("ETag", entry.etag);
      // Enable only after Cloudflare bypass rules isolate document requests.
      const ttl = Number(process.env.EVERUNFOLD_CLOUDFLARE_ARTICLE_TTL);
      const remaining = Math.floor((entry.expires - Date.now()) / 1000);
      const share =
        Number.isInteger(ttl) &&
        ttl > 0 &&
        ttl <= 60 &&
        remaining > 0 &&
        page.path.endsWith(".html");
      headers.set(
        "Cloudflare-CDN-Cache-Control",
        share
          ? `public, max-age=${Math.min(ttl, remaining)}, must-revalidate`
          : "no-store",
      );
      const tags = request.headers["if-none-match"];
      if (
        tags?.split(",").some((tag) => {
          const value = tag.trim();
          return (
            value === "*" ||
            value === entry.etag ||
            value === entry.etag.slice(2)
          );
        })
      )
        return new Response(null, { status: 304, headers });
    }
    return new Response(entry.html, { headers });
  }
  headers.set(status, "MISS");
  if (!cache.begin(key)) return;
  response.once("close", () => cache.finish(key));
  const expires = Date.now() + page.ttl * 1000;
  captureDocument(response, (html, link) => {
    if (!scope.skipCache && cache.sameVersion(version))
      cache.store(key, html, expires, link);
  });
}

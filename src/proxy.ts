import { cachedDocument, documentLifetime } from "@/server/page-cache/document";
import { currentPublicRequest } from "@/server/public-request";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  readPublicSnapshot,
  SnapshotUnavailable,
} from "@/core/content/snapshot";
import { hasPublicRoute } from "@/core/content/routes";
import { resolveManagedPage } from "@/core/pages/resolve";
import { resolveContent } from "@/core/content/query";
import { failureDocument } from "@/themes/argon/failure/document";
import {
  failurePage,
  type HttpFailureKind,
} from "@/core/navigation/failure-page";
import { isManagementRoute } from "@/core/auth/routes";
import { readConfiguration } from "@/core/config/server";
import { browserProtocolHeader } from "@/core/config/browser-api";
import {
  localeOf,
  localePath,
  localizeHref,
  messageLocale,
} from "@/core/i18n/locale";
import { normalizeCatalog } from "@/core/i18n/catalog";
import { localizedCodePath } from "@/core/i18n/routes";
import {
  glossarySlug,
  glossaryTermPath,
  publishedGlossaryTerm,
} from "@/core/glossary/routes";
import { readPublicGlossaryTerm } from "@/core/glossary/server";
import { indexable } from "@/core/seo/policy";
import { readingPage } from "@/core/pages/reading-pages";

function publicFailure(kind: HttpFailureKind) {
  const { status } = failurePage(kind);
  return new NextResponse(failureDocument(kind), {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, follow",
      ...(status === 503 ? { "Retry-After": "60" } : {}),
    },
  });
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const headers = new Headers(request.headers);
  headers.set(browserProtocolHeader, request.nextUrl.protocol);
  headers.set("x-everunfold-path", path);
  headers.set("x-everunfold-management", "false");
  if (isManagementRoute(request.nextUrl.pathname)) {
    if (/^\/admin\/_nodes(?:\/|$)/.test(path)) {
      const monitor = readConfiguration().nodesMonitor;
      if (
        !monitor.enabled ||
        !monitor.origin ||
        request.headers.get("host")?.toLowerCase() !==
          new URL(monitor.origin).host ||
        request.nextUrl.protocol !== new URL(monitor.origin).protocol
      ) {
        if (/\/local\/?$/.test(path)) {
          return NextResponse.json(
            { error: "节点诊断未启用" },
            { status: 404, headers: { "Cache-Control": "private, no-store" } },
          );
        }
        return new NextResponse(failureDocument(404), {
          status: 404,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "private, no-store",
          },
        });
      }
    }
    headers.set(
      "x-everunfold-locale",
      localeOf(request.cookies.get("everunfold-admin-locale")?.value),
    );
    headers.set("x-everunfold-management", "true");
    headers.set(
      "x-everunfold-ui-locale",
      messageLocale(
        request.cookies.get("everunfold-admin-ui")?.value ??
          request.cookies.get("everunfold-admin-locale")?.value,
      ),
    );
    const response = NextResponse.next({ request: { headers } });
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }
  try {
    const started = performance.now();
    const snapshot = await readPublicSnapshot();
    const snapshotTime = performance.now() - started;
    const catalog = normalizeCatalog(
      snapshot.site.settings?.site.language_catalog,
    );
    const content = resolveContent(snapshot, path);
    const managed = resolveManagedPage(snapshot, path);
    const locale = content
      ? localeOf(content.language)
      : managed?.source === "custom" && managed.language
        ? localeOf(managed.language)
        : localePath(path, catalog);
    headers.set("x-everunfold-locale", locale);
    headers.set(
      "x-everunfold-ui-locale",
      catalog.languages.find((item) => item.code === locale)?.ui_locale ??
        catalog.languages.find((item) => item.code === catalog.default_code)!
          .ui_locale,
    );
    const codePath = localizedCodePath(snapshot, path);
    const active = catalog.languages.some(
      (item) => item.code === locale && item.enabled,
    );
    const defaultLanguage = catalog.languages.find(
      (item) => item.code === catalog.default_code,
    )!;
    const termSlug = glossarySlug(path, catalog);
    let termIndexable = true;
    let termVariant: unknown;
    if (termSlug) {
      const published = publishedGlossaryTerm(snapshot, termSlug, locale);
      if (snapshot.glossary != null && !published) return publicFailure(404);
      const result = await readPublicGlossaryTerm(termSlug, locale);
      if (result.status === "missing") return publicFailure(404);
      if (result.status === "plugin-sync") return publicFailure("plugin-sync");
      if (result.status !== "ready") return publicFailure(503);
      const target = glossaryTermPath(result.term, catalog);
      if (!target) return publicFailure(404);
      const redirect = new URL(request.url);
      if (target !== redirect.pathname) {
        // NextURL preserves the incoming trailing slash when serializing.
        redirect.pathname = target;
        const response = NextResponse.redirect(redirect, 307);
        response.headers.set("Cache-Control", "no-store");
        return response;
      }
      termVariant = result.term;
      termIndexable = indexable(snapshot.site, result.term);
    }
    if (
      !content &&
      !managed &&
      !codePath &&
      defaultLanguage.prefix &&
      hasPublicRoute(snapshot, path)
    ) {
      const canonical = request.nextUrl.clone();
      canonical.pathname = localizeHref(path, catalog.default_code, catalog);
      const redirect = NextResponse.redirect(canonical, 307);
      redirect.headers.set("Cache-Control", "no-store");
      return redirect;
    }
    if (
      (!content && !managed && !active) ||
      !hasPublicRoute(snapshot, codePath ?? path)
    ) {
      return publicFailure(404);
    }
    const publicHeaders = new Headers();
    publicHeaders.set("Content-Language", locale);
    publicHeaders.set(
      "Server-Timing",
      `snapshot;dur=${snapshotTime.toFixed(1)}, route;dur=${(performance.now() - started - snapshotTime).toFixed(1)}`,
    );
    publicHeaders.set("Referrer-Policy", "strict-origin-when-cross-origin");
    publicHeaders.set("X-Content-Type-Options", "nosniff");
    // Collect only the directive name. Do not persist browser-supplied URLs.
    publicHeaders.set(
      "Content-Security-Policy-Report-Only",
      "base-uri 'self'; frame-ancestors 'self'; object-src 'none'; report-uri /__diagnostics/csp",
    );
    const base = codePath ?? path;
    const assigned =
      base === "/"
        ? readingPage(snapshot, "home_page_id", locale)
        : base === "/article"
          ? readingPage(snapshot, "posts_page_id", locale)
          : undefined;
    if (
      !termIndexable ||
      !active ||
      !indexable(snapshot.site, content ?? managed ?? assigned) ||
      base === "/search" ||
      base === "/ss" ||
      (base === "/" &&
        (request.nextUrl.searchParams.has("q") ||
          request.nextUrl.searchParams.has("s")))
    )
      publicHeaders.set("X-Robots-Tag", "noindex, follow");
    const ttl =
      active && !managed && !assigned
        ? documentLifetime(base, content, !!termSlug)
        : 0;
    const pageCache = currentPublicRequest()?.pageCache;
    if (ttl && pageCache) {
      const hit = await cachedDocument(
        {
          ...pageCache,
          path,
          locale,
          ttl,
          article: content?.kind === "article" && !termSlug,
          variant: termVariant,
        },
        publicHeaders,
      );
      if (hit) return hit;
    }
    return NextResponse.next({ request: { headers }, headers: publicHeaders });
  } catch (error) {
    return publicFailure(
      error instanceof SnapshotUnavailable && error.reason === "unsynced"
        ? "content-sync"
        : 503,
    );
  }
}
export const config = {
  matcher: [
    "/((?!_next/|__plugins/|plugin-assets/|themes/|reference/|content-features/|media/|uploads/|health/|favicon.ico|robots.txt|sitemap.xml|feed.xml|atom.xml).*)",
  ],
};

"use client";

import { isAdminEntryPath } from "@/core/admin/pathname";
import { useRouter } from "next/navigation";
import { useMemo, useSyncExternalStore } from "react";

export function requiresDocumentNavigation(href?: string) {
  // location.origin describes the URL, even when the document's origin is opaque.
  if (window.origin === "null") return true;
  if (!href) return false;
  const target = new URL(href, location.href);
  return (
    isAdminEntryPath(target.pathname) !== isAdminEntryPath(location.pathname) ||
    (isAdminEntryPath(target.pathname) &&
      target.searchParams.has("__ew_node") &&
      target.searchParams.get("__ew_node") !==
        document.documentElement.dataset.frontendNode)
  );
}

const subscribe = () => () => {};
const untilHydrated = () => true;

export function useDocumentNavigation() {
  return useSyncExternalStore(
    subscribe,
    requiresDocumentNavigation,
    untilHydrated,
  );
}

export function navigateDocument(href: string, replace = false) {
  const frame = window as Window & {
    __ewNavigate?: (href: string, replace: boolean) => boolean;
  };
  if (frame.__ewNavigate?.(href, replace)) return;
  if (replace) window.location.replace(href);
  else window.location.assign(href);
}

type PageRouter = Pick<
  ReturnType<typeof useRouter>,
  "push" | "replace" | "prefetch"
>;

/** Read the document origin at the time of the action, including the first redirect after hydration. */
export function useDocumentAwareRouter(): PageRouter {
  const router = useRouter();
  return useMemo<PageRouter>(
    () => ({
      push(href, options) {
        if (requiresDocumentNavigation(href)) navigateDocument(href);
        else router.push(href, options);
      },
      replace(href, options) {
        if (requiresDocumentNavigation(href)) navigateDocument(href, true);
        else router.replace(href, options);
      },
      prefetch(href, options) {
        if (!requiresDocumentNavigation(href)) router.prefetch(href, options);
      },
    }),
    [router],
  );
}

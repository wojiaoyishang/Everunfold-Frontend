"use client";

import { useSyncExternalStore } from "react";

export function requiresDocumentNavigation() {
  // location.origin describes the URL, even when the document's origin is opaque.
  return window.origin === "null";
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

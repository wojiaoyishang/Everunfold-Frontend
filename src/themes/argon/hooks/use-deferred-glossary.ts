"use client";
import { useEffect, useMemo, useState } from "react";

/** The idle callback belongs to one enabled article revision. */
export function useDeferredGlossary(
  enabled: boolean,
  contentId?: string,
  revision?: string,
) {
  const request = useMemo(
    () => (enabled && contentId && revision ? { contentId, revision } : null),
    [enabled, contentId, revision],
  );
  const [ready, setReady] = useState<typeof request>(null);
  useEffect(() => {
    if (!request) return;
    const start = () => setReady(request);
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(start, { timeout: 1200 });
      return () => window.cancelIdleCallback?.(handle);
    }
    const timer = window.setTimeout(start, 350);
    return () => window.clearTimeout(timer);
  }, [request]);
  return request !== null && request === ready;
}

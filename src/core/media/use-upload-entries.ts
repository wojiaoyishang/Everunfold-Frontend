"use client";

import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import type { UploadStepLabel } from "@/core/contracts/settings";
import type { UploadQueue } from "./upload-queue";

// The site, account and editor own a transfer. Renewing a CSRF token must
// not discard an active job or an already-issued receipt.
export function useUploadSession(resource: string) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const { id } = useAdminAccount();
  const token = useRef(csrfToken);
  useLayoutEffect(() => {
    token.current = csrfToken;
  }, [csrfToken]);
  return useMemo(
    () => ({ baseUrl, id, resource, csrf: () => token.current }),
    [baseUrl, id, resource],
  );
}

export function useUploadEntries<T, P>(
  queue: UploadQueue<T, P>,
  plannedSteps?: readonly UploadStepLabel[],
  owned = true,
) {
  useLayoutEffect(() => {
    if (!owned) return;
    queue.start();
    return () => queue.dispose();
  }, [queue, owned]);
  const entries = useSyncExternalStore(
    queue.subscribe,
    queue.snapshot,
    queue.snapshot,
  );
  return useMemo(
    () =>
      plannedSteps?.length
        ? entries.map((entry) =>
            entry.workflow && !entry.steps ? { ...entry, plannedSteps } : entry,
          )
        : entries,
    [entries, plannedSteps],
  );
}

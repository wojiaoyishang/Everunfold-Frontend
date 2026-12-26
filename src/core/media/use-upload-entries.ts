"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { UploadStepLabel } from "@/core/contracts/settings";
import type { UploadQueue } from "./upload-queue";

export function useUploadEntries<T, P>(
  queue: UploadQueue<T, P>,
  plannedSteps?: readonly UploadStepLabel[],
  owned = true,
) {
  useEffect(() => {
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

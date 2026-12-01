"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { UploadQueue } from "./upload-queue";

export function useUploadEntries<T, P>(queue: UploadQueue<T, P>) {
  useEffect(() => {
    queue.start();
    return () => queue.dispose();
  }, [queue]);
  return useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot);
}

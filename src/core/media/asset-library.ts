"use client";
import { useEffect, useMemo, useState } from "react";
import { useAdminRequest } from "@/core/admin/account-context";
import { useMediaUploadLimits } from "./upload-limits";
import { useUploadEntries } from "./use-upload-entries";
import { UploadQueue } from "./upload-queue";
import type { WorkflowRequestOptions } from "./upload-workflow";
export { InvalidUpload } from "./upload-queue";
export interface LibraryAdapter<T, P> {
  read: (
    base: string,
    query: string,
    page: number,
    kind: string,
    csrf: string,
    signal: AbortSignal,
  ) => Promise<{ items: T[]; total: number; page_size?: number }>;
  prepare: (file: File, kind: string, baseUrl: string) => Promise<P>;
  write: (
    base: string,
    payload: P,
    csrf: string,
    options: WorkflowRequestOptions,
  ) => Promise<T>;
  unavailable: string;
  rejected: string;
}
/** Shared query and upload lifecycle for the font, icon and media libraries. */
export function useAssetLibrary<T, P>(
  adapter: LibraryAdapter<T, P>,
  kind = "all",
) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const limits = useMediaUploadLimits();
  const [catalog, setCatalog] = useState({
    items: [] as T[],
    total: 0,
    pages: 1,
  });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [queryError, setQueryError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const result = await adapter.read(
          baseUrl,
          query,
          page,
          kind,
          csrfToken,
          abort.signal,
        );
        if (abort.signal.aborted) return;
        const pageSize =
          result.page_size && result.page_size > 0 ? result.page_size : 60;
        const pages = Math.max(1, Math.ceil(result.total / pageSize));
        setQueryError("");
        if (page > pages) {
          setPage(pages);
          return;
        }
        setCatalog({ items: result.items, total: result.total, pages });
      } catch {
        if (abort.signal.aborted) return;
        setQueryError(adapter.unavailable);
      }
      setLoading(false);
    }, 180);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [adapter, baseUrl, csrfToken, query, page, kind, refresh]);
  const queue = useMemo(
    () =>
      new UploadQueue<T, P>({
        prepare: (file, context) => adapter.prepare(file, context, baseUrl),
        workflow: true,
        send: (payload, signal, onUploadProgress, tracking) =>
          adapter.write(baseUrl, payload, csrfToken, {
            signal,
            onUploadProgress,
            ...tracking,
          }),
        completed: () => {
          setRefresh((v) => v + 1);
        },
        rejected: adapter.rejected,
      }),
    [adapter, baseUrl, csrfToken],
  );
  const uploads = useUploadEntries(queue, limits?.plugin_steps);
  return {
    ...catalog,
    limits,
    query,
    setQuery: (q: string) => {
      setQuery(q);
      setPage(1);
    },
    page,
    setPage,
    loading,
    error: queryError,
    refresh: () => setRefresh((v) => v + 1),
    queue,
    uploads,
    upload: (files: File[]) => queue.add(files, kind),
  };
}

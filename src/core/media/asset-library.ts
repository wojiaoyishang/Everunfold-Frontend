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
export function useAssetLibrary<T, P extends { file: File }>(
  adapter: LibraryAdapter<T, P>,
  kind = "all",
  itemsPerPage?: number,
  queryEnabled = true,
  shared?: { queue?: UploadQueue<T, P>; query?: string; page?: number },
) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const limits = useMediaUploadLimits();
  const [catalog, setCatalog] = useState({
    items: [] as T[],
    total: 0,
    pages: 1,
    pageSize: 60,
    batch: 1,
    query: "",
  });
  const [query, setQuery] = useState(shared?.query ?? "");
  const [page, setPage] = useState(shared?.page ?? 1);
  // A preview picker can show several smaller card pages from one metadata request.
  const pagesPerBatch = itemsPerPage
    ? Math.ceil(catalog.pageSize / itemsPerPage)
    : 1;
  const batch = Math.floor((page - 1) / pagesPerBatch) + 1;
  const [loading, setLoading] = useState(true);
  const [queryError, setQueryError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const external = shared?.queue;
  const queue = useMemo(
    () =>
      external ??
      new UploadQueue<T, P>({
        prepare: (file, context) => adapter.prepare(file, context, baseUrl),
        sourceFile: (payload) => payload.file,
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
    [external, adapter, baseUrl, csrfToken],
  );
  const uploads = useUploadEntries(queue, limits?.plugin_steps, !external);
  const completed = external
    ? uploads.filter((entry) => entry.state === "done").length
    : 0;
  useEffect(() => {
    if (!queryEnabled) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const result = await adapter.read(
          baseUrl,
          query,
          batch,
          kind,
          csrfToken,
          abort.signal,
        );
        if (abort.signal.aborted) return;
        const pageSize =
          result.page_size && result.page_size > 0 ? result.page_size : 60;
        const cardLimit = itemsPerPage ?? pageSize;
        const pages = Math.max(
          1,
          Math.floor(result.total / pageSize) *
            Math.ceil(pageSize / cardLimit) +
            Math.ceil((result.total % pageSize) / cardLimit),
        );
        setQueryError("");
        setCatalog({
          items: result.items,
          total: result.total,
          pages,
          pageSize,
          batch,
          query,
        });
        setPage((current) => Math.min(current, pages));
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
  }, [
    adapter,
    baseUrl,
    csrfToken,
    query,
    batch,
    kind,
    refresh,
    completed,
    itemsPerPage,
    queryEnabled,
  ]);
  const currentBatch = catalog.batch === batch && catalog.query === query;
  const offset =
    ((page - 1) % pagesPerBatch) * (itemsPerPage ?? catalog.pageSize);
  return {
    items: !currentBatch
      ? []
      : itemsPerPage
        ? catalog.items.slice(offset, offset + itemsPerPage)
        : catalog.items,
    pages: catalog.pages,
    total: catalog.total,
    limits,
    query,
    setQuery: (q: string) => {
      setQuery(q);
      setPage(1);
    },
    page,
    setPage,
    loading: loading || (!currentBatch && !queryError),
    error: queryError,
    refresh: () => setRefresh((v) => v + 1),
    queue,
    uploads,
    upload: (files: File[]) => queue.add(files, kind),
  };
}

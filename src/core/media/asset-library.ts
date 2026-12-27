"use client";
import { useEffect, useMemo, useState } from "react";
import { useMediaUploadLimits } from "./upload-limits";
import { useUploadEntries, useUploadSession } from "./use-upload-entries";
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
  const session = useUploadSession("library");
  const view = useMemo(
    () => ({ session, adapter, kind, itemsPerPage }),
    [session, adapter, kind, itemsPerPage],
  );
  const limits = useMediaUploadLimits();
  const [catalog, setCatalog] = useState({
    view: null as typeof view | null,
    items: [] as T[],
    total: 0,
    pages: 1,
    pageSize: 60,
    batch: 1,
    query: "",
  });
  const [query, setQuery] = useState(shared?.query ?? "");
  const [search, setSearch] = useState(query);
  useEffect(() => {
    if (query === search) return;
    const timer = setTimeout(() => setSearch(query), 180);
    return () => clearTimeout(timer);
  }, [query, search]);
  const [page, setPage] = useState(shared?.page ?? 1);
  // A preview picker can show several smaller card pages from one metadata request.
  const pagesPerBatch = itemsPerPage
    ? Math.ceil(catalog.pageSize / itemsPerPage)
    : 1;
  const batch = Math.floor((page - 1) / pagesPerBatch) + 1;

  const [refresh, setRefresh] = useState(0);
  const external = shared?.queue;
  const queue = useMemo(
    () =>
      external ??
      new UploadQueue<T, P>({
        prepare: (file, context) =>
          adapter.prepare(file, context, session.baseUrl),
        sourceFile: (payload) => payload.file,
        workflow: true,
        send: (payload, signal, onUploadProgress, tracking) =>
          adapter.write(session.baseUrl, payload, session.csrf(), {
            signal,
            onUploadProgress,
            ...tracking,
          }),
        completed: () => {
          setRefresh((v) => v + 1);
        },
        rejected: adapter.rejected,
      }),
    [external, adapter, session],
  );
  const uploads = useUploadEntries(queue, limits?.plugin_steps, !external);
  const completed = external
    ? uploads.filter((entry) => entry.state === "done").length
    : 0;
  const request = useMemo(
    () => ({ view, search, batch, refresh, completed }),
    [view, search, batch, refresh, completed],
  );
  const [settled, setSettled] = useState<{
    request: typeof request;
    error: string;
  }>();
  useEffect(() => {
    if (!queryEnabled || query !== request.search) return;
    const abort = new AbortController();
    const { adapter, kind, itemsPerPage, session } = request.view;
    const { batch, search } = request;
    async function load() {
      try {
        const result = await adapter.read(
          session.baseUrl,
          search,
          batch,
          kind,
          session.csrf(),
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
        setCatalog({
          view: request.view,
          items: result.items,
          total: result.total,
          pages,
          pageSize,
          batch,
          query: search,
        });
        setPage((current) => Math.min(current, pages));
        setSettled({ request, error: "" });
      } catch {
        if (!abort.signal.aborted)
          setSettled({ request, error: adapter.unavailable });
      }
    }
    void load();
    return () => abort.abort();
  }, [queryEnabled, query, request]);
  const loading =
    queryEnabled && (query !== search || settled?.request !== request);
  const error = !loading && settled?.request === request ? settled.error : "";
  const currentView =
    catalog.view === view && catalog.query === query && !error;
  const currentBatch = currentView && catalog.batch === batch;
  const offset =
    ((page - 1) % pagesPerBatch) * (itemsPerPage ?? catalog.pageSize);
  return {
    items: !currentBatch
      ? []
      : itemsPerPage
        ? catalog.items.slice(offset, offset + itemsPerPage)
        : catalog.items,
    pages: currentView ? catalog.pages : 1,
    total: currentView ? catalog.total : 0,
    limits,
    query,
    setQuery: (q: string) => {
      setQuery(q);
      setPage(1);
    },
    page,
    setPage,
    loading,
    error,
    refresh: () => setRefresh((v) => v + 1),
    queue,
    uploads,
    upload: (files: File[]) => queue.add(files, kind),
  };
}

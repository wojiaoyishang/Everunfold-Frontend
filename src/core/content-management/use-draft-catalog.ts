"use client";
import { useEffect, useMemo, useState } from "react";
import {
  queryDrafts,
  readContentTypes,
  readEditorOptions,
} from "@/core/contracts/content-admin";
import type {
  ContentTypeDefinition,
  DraftCatalog,
  EditorCatalog,
} from "@/core/contracts/content-admin";
import { useAdminRequest, useAdminAccount } from "@/core/admin/account-context";
import { useAdminPageSize } from "@/core/browser/admin-page-size";
import { draftError } from "./draft-state";
import {
  catalogQuery,
  defaultFilters,
  parseCatalogQuery,
  type CatalogFilters,
} from "./catalog-query";

export function useDraftCatalog(type: ContentTypeDefinition) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const { pageSize, setPageSize } = useAdminPageSize(`content.${type.id}`);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [filters, setFilters] = useState<CatalogFilters>(defaultFilters);
  const [page, setPage] = useState(1);
  const account = useAdminAccount();
  const scope = JSON.stringify([baseUrl, account.id, type.id]);
  const [restored, setRestored] = useState("");
  const ready = restored === scope;
  const [revision, setRevision] = useState(0);
  const [optionsRevision, setOptionsRevision] = useState(0);
  const memory = `everunfold.content-list.${scope}`;
  useEffect(() => {
    const restore = () => {
      let source = location.search;
      if (!source) {
        try {
          source = sessionStorage.getItem(memory) ?? "";
        } catch {}
      }
      const saved = parseCatalogQuery(source);
      setFilters(saved.filters);
      setSearch(saved.search);
      setAppliedSearch(saved.search);
      setPage(saved.page);
      setRestored(scope);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [memory, scope]);
  useEffect(() => {
    if (!ready) return;
    const query = catalogQuery(filters, appliedSearch, page);
    window.history.replaceState(
      null,
      "",
      location.pathname + (query ? `?${query}` : ""),
    );
    try {
      sessionStorage.setItem(memory, query);
    } catch {}
  }, [filters, appliedSearch, page, memory, ready]);
  // Read-only rows are useful even while their editor controls are unavailable.
  // Only an explicit refresh or a changed account/type needs another metadata read.
  const check = useMemo(
    () => ({
      scope,
      baseUrl,
      revision,
      editor: type.editor,
      id: type.id,
      title: type.title_required,
      excerpt: type.supports_excerpt,
    }),
    [
      scope,
      baseUrl,
      revision,
      type.id,
      type.editor,
      type.title_required,
      type.supports_excerpt,
    ],
  );
  const [checked, setChecked] = useState<{
    check: typeof check;
    error: string;
  }>();
  useEffect(() => {
    const abort = new AbortController();
    void readContentTypes(check.baseUrl, { signal: abort.signal }).then(
      ({ data }) => {
        if (abort.signal.aborted) return;
        const active = data.items.find((item) => item.id === check.id);
        const valid =
          active &&
          active.editor === check.editor &&
          active.title_required === check.title &&
          active.supports_excerpt === check.excerpt;
        setChecked({
          check,
          error: valid ? "" : "内容类型配置已变化，请更新前端后重试。",
        });
      },
      (reason) => {
        if (!abort.signal.aborted)
          setChecked({ check, error: draftError(reason) });
      },
    );
    return () => abort.abort();
  }, [check]);

  const options = useMemo(
    () => ({ check, optionsRevision }),
    [check, optionsRevision],
  );
  const [editor, setEditor] = useState<{
    options: typeof options;
    terms: EditorCatalog | null;
  }>();
  useEffect(() => {
    const abort = new AbortController();
    void readEditorOptions(options.check.baseUrl, {
      signal: abort.signal,
    }).then(
      ({ data }) => {
        if (!abort.signal.aborted) setEditor({ options, terms: data });
      },
      () => {
        if (!abort.signal.aborted) setEditor({ options, terms: null });
      },
    );
    return () => abort.abort();
  }, [options]);

  // Bind loading to the request, including its completion. Repeating a no-op
  // such as clearing an already empty filter must not start an endless spinner.
  const request = useMemo(
    () => ({
      scope,
      baseUrl,
      csrfToken,
      revision,
      input: {
        type_id: type.id,
        search: appliedSearch,
        ...filters,
        page,
        page_size: pageSize,
      },
    }),
    [
      scope,
      baseUrl,
      csrfToken,
      revision,
      type.id,
      appliedSearch,
      filters,
      page,
      pageSize,
    ],
  );
  const [response, setResponse] = useState<{
    request: typeof request;
    data: DraftCatalog | null;
    error: string;
  }>();
  const { updated_from, updated_to } = filters;
  const invalid = updated_from && updated_to && updated_from > updated_to;
  useEffect(() => {
    if (!ready || invalid) return;
    const abort = new AbortController();
    void queryDrafts(request.baseUrl, request.input, request.csrfToken, {
      signal: abort.signal,
    }).then(
      ({ data }) => {
        if (abort.signal.aborted) return;
        setResponse({ request, data, error: "" });
        const last = Math.max(1, Math.ceil(data.total / data.page_size));
        if (request.input.page > last) setPage(last);
      },
      (reason) => {
        if (!abort.signal.aborted)
          setResponse({ request, data: null, error: draftError(reason) });
      },
    );
    return () => abort.abort();
  }, [request, ready, invalid]);
  const loading = !invalid && (!ready || response?.request !== request);
  const result =
    !invalid &&
    response?.request.scope === scope &&
    (response.request.input.status === "trash") === (filters.status === "trash")
      ? response.data
      : null;
  const error = invalid
    ? "结束时间应晚于开始时间。"
    : (response?.request === request && response.error) ||
      (checked?.check === check && checked.error) ||
      "";
  const compatible = checked?.check === check && !error;
  const update = (patch: Partial<CatalogFilters>) => {
    setFilters((value) => ({ ...value, ...patch }));
    setPage(1);
  };
  return {
    result,
    terms: editor?.options === options ? editor.terms : null,
    termsFailed: editor?.options === options && !editor.terms,
    retryTerms: () => setOptionsRevision((v) => v + 1),
    loading,
    error,
    compatible,
    search,
    appliedSearch,
    filters,
    language: filters.language ?? "__all",
    setLanguage: (value: string) =>
      update({ language: value === "__all" ? null : value }),
    status: filters.status ?? "all",
    setStatus: (status: CatalogFilters["status"]) => update({ status }),
    page,
    pageSize,
    setPageSize: (size: number) => {
      if (size === pageSize) return;
      setPage(1);
      setPageSize(size);
    },
    setSearch,
    update,
    submitSearch: () => {
      setAppliedSearch(search.trim());
      setPage(1);
      setRevision((v) => v + 1);
    },
    clearSearch: () => {
      setSearch("");
      setAppliedSearch("");
      setPage(1);
    },
    clearFilters: () => {
      setFilters(defaultFilters);
      setSearch("");
      setAppliedSearch("");
      setPage(1);
    },
    setPage,
    refresh: () => {
      setRevision((v) => v + 1);
    },
  };
}

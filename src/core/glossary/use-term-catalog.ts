"use client";

import { useEffect, useState } from "react";
import {
  queryGlossaryTerms,
  type GlossaryContract,
} from "@/core/contracts/glossary";

export function useTermCatalog(
  baseUrl: string,
  csrfToken: string,
  search: string,
  status: GlossaryContract["query"]["status"],
  tag = "",
) {
  const [catalog, setCatalog] = useState<NonNullable<
    GlossaryContract["list"]["data"]
  > | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      setError(false);
      try {
        const response = await queryGlossaryTerms(
          baseUrl,
          {
            search,
            status,
            tag: tag || null,
            language: null,
            page: 1,
            page_size: 100,
          },
          csrfToken,
          { signal },
        );
        if (!signal.aborted) setCatalog(response.data);
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [baseUrl, csrfToken, search, status, tag, refresh]);
  return {
    catalog,
    loading,
    error,
    reload: () => setRefresh((value) => value + 1),
  };
}

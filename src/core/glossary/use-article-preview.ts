"use client";

import { useEffect, useState } from "react";
import {
  previewGlossaryArticles,
  type TermArticles,
} from "@/core/contracts/glossary";
import { useAdminRequest } from "@/core/admin/account-context";
import type { TermFields } from "./term-draft";

export function useArticlePreview(
  termId: string,
  fields: TermFields,
  search: string,
) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const {
    language,
    title,
    slug,
    aliases,
    auto_match_title,
    match_rules,
    tags,
    article_relations,
  } = fields;
  const [result, setResult] = useState<{
    data: TermArticles | null;
    search: string;
  }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      previewGlossaryArticles(
        baseUrl,
        {
          term_id: termId,
          language,
          title: title.trim() || undefined,
          slug: slug.trim() || undefined,
          aliases,
          auto_match_title,
          match_rules,
          tags,
          article_relations,
          search,
        },
        csrfToken,
        { signal: controller.signal },
      )
        .then(({ data }) => {
          if (!controller.signal.aborted && data.term_id === termId)
            setResult({ data, search });
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ data: null, search });
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    baseUrl,
    csrfToken,
    termId,
    language,
    title,
    slug,
    aliases,
    auto_match_title,
    match_rules,
    tags,
    article_relations,
    search,
    retry,
  ]);
  return {
    preview: result?.data,
    candidates: result?.search === search ? result.data?.candidates : undefined,
    failed: result?.data === null,
    reload: () => setRetry((x) => x + 1),
  };
}

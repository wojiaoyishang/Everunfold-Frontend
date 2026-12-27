"use client";

import { useEffect, useState } from "react";
import {
  previewGlossaryRelations,
  readGlossaryIndex,
  type PublicGlossaryTerm,
  type RelatedTerm,
} from "@/core/contracts/glossary";
import { useAdminRequest } from "@/core/admin/account-context";
import type { TermFields } from "./term-draft";

export function useTermRelations(termId: string, fields: TermFields) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const {
    body,
    language,
    summary,
    title,
    aliases,
    auto_match_title,
    match_rules,
    tags,
    relations,
  } = fields;
  const [retry, setRetry] = useState(0);
  const [catalog, setCatalog] = useState<PublicGlossaryTerm[] | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [preview, setPreview] = useState<RelatedTerm[] | null>(null);
  const [previewError, setPreviewError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    readGlossaryIndex(baseUrl, undefined, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setCatalog(data.terms);
          setCatalogError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalogError(true);
      });
    return () => controller.abort();
  }, [baseUrl, retry]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (
        !title.trim() &&
        !aliases?.length &&
        !tags?.length &&
        !match_rules?.length &&
        !relations?.length &&
        !summary?.trim() &&
        !body.some((block) => block.content.trim())
      ) {
        setPreview([]);
        setPreviewError(false);
        return;
      }
      previewGlossaryRelations(
        baseUrl,
        {
          term_id: termId,
          body,
          language,
          summary,
          title: title.trim() || undefined,
          aliases,
          auto_match_title,
          match_rules,
          tags,
          relations,
        },
        csrfToken,
        { signal: controller.signal },
      )
        .then(({ data }) => {
          if (!controller.signal.aborted && data.term_id === termId) {
            setPreview(data.terms);
            setPreviewError(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setPreview(null);
            setPreviewError(true);
          }
        });
    }, 650);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    baseUrl,
    csrfToken,
    termId,
    body,
    language,
    summary,
    title,
    aliases,
    auto_match_title,
    match_rules,
    tags,
    relations,
    retry,
  ]);
  return {
    catalog,
    preview,
    failed: catalogError || previewError,
    reload: () => setRetry((value) => value + 1),
  };
}

"use client";

import { useEffect, useState } from "react";
import { usePublicAccount } from "@/core/auth/use-public-account";
import {
  readRelatedGlossaryTerms,
  type RelatedTerm,
} from "@/core/contracts/glossary";
import { glossaryEditHref, glossaryTermPath } from "@/core/glossary/routes";
import { relationLabel } from "@/core/glossary/relation-labels";
import { Button } from "../components/ui/primitives";
import glossary from "./glossary.module.css";
import {
  UiText,
  useLanguageCatalog,
  useLocale,
  useT,
} from "@/core/i18n/provider";
import { useReaderBaseUrl } from "../components/reader-data";
import { Icon } from "../components/icon";
import { RouteLink } from "../components/ui/route-link";
import { AppLink } from "../components/navigation-link";
import styles from "../components/content-edit-link.module.css";

export function GlossaryEditLink({ id }: { id: string }) {
  const { state } = usePublicAccount(useReaderBaseUrl());
  const user = state.phase === "ready" ? state.session.user : null;
  const href = glossaryEditHref(id, user ?? null);
  return href ? (
    <RouteLink href={href} className={styles.link}>
      <Icon name="edit" />
      <UiText text="编辑" />
    </RouteLink>
  ) : null;
}

export function RelatedTerms({ id }: { id: string }) {
  const baseUrl = useReaderBaseUrl();
  const { locale } = useLocale();
  const catalog = useLanguageCatalog();
  const t = useT();
  const key = `${baseUrl}:${locale}:${id}`;
  const [expandedKey, setExpandedKey] = useState("");
  const expanded = expandedKey === key;
  const [result, setResult] = useState<{
    key: string;
    terms: RelatedTerm[];
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    readRelatedGlossaryTerms(baseUrl, id, locale, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted && data.term_id === id)
          setResult({ key, terms: data.terms });
      })
      .catch(() => {
        // Optional footnotes should never block a published term.
      });
    return () => controller.abort();
  }, [baseUrl, id, locale, key]);
  const items = (result?.key === key ? result.terms : []).flatMap((term) => {
    const href = glossaryTermPath(term, catalog);
    return href ? [{ term, href }] : [];
  });
  if (!items.length) return null;
  return (
    <aside
      className="glossary-footnotes"
      aria-labelledby={`related-${id}`}
      data-glossary-footnotes
    >
      <header>
        <Icon name="book" />
        <h2 id={`related-${id}`}>{t("相关术语")}</h2>
      </header>
      <ul>
        {items.slice(0, expanded ? undefined : 6).map(({ term, href }) => (
          <li key={term.id}>
            <AppLink
              href={href}
              localize={false}
              aria-label={`${t("打开术语：{title}", { title: term.title })} · ${relationLabel(term, t)}`}
            >
              <strong title={term.title}>{term.title}</strong>
              <span className={glossary.relatedCopy}>
                <span title={term.summary}>
                  {term.summary || t("查看词条了解详情")}
                </span>
                <small>{relationLabel(term, t)}</small>
              </span>
              <Icon name="chevron" />
            </AppLink>
          </li>
        ))}
      </ul>
      {items.length > 6 && (
        <Button
          className={glossary.showMore}
          aria-expanded={expanded}
          onClick={() => setExpandedKey(expanded ? "" : key)}
        >
          {expanded
            ? t("收起")
            : t("查看全部 {count} 条", { count: items.length })}
        </Button>
      )}
    </aside>
  );
}

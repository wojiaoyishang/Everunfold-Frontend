"use client";

import { useEffect, useState } from "react";
import { usePublicAccount } from "@/core/auth/use-public-account";
import {
  readRelatedGlossaryTerms,
  readRelatedGlossaryArticles,
  type RelatedArticle,
  type RelatedTerm,
} from "@/core/contracts/glossary";
import { glossaryEditHref, glossaryTermPath } from "@/core/glossary/routes";
import { articleLabel, relationLabel } from "@/core/glossary/relation-labels";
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
  const [articles, setArticles] = useState<{
    key: string;
    items: RelatedArticle[];
  }>();
  const [result, setResult] = useState<{
    key: string;
    terms: RelatedTerm[];
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    readRelatedGlossaryArticles(baseUrl, id, locale, {
      signal: controller.signal,
    })
      .then(({ data }) => {
        if (!controller.signal.aborted && data.term_id === id)
          setArticles({ key, items: data.articles });
      })
      .catch(() => {
        /* Related articles are optional and independent of terms. */
      });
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
    return href
      ? [
          {
            id: term.id,
            title: term.title,
            reason: relationLabel(term, t),
            href,
          },
        ]
      : [];
  });
  const links = (articles?.key === key ? articles.items : []).flatMap(
    (article) =>
      /^\/(?![\/\\])/.test(article.path)
        ? [
            {
              id: article.id,
              title: article.title,
              reason: articleLabel(article, t),
              href: article.path,
            },
          ]
        : [],
  );
  return (
    <>
      <RelatedSection
        key={key}
        id={`related-${id}`}
        title={t("相关术语")}
        items={items}
      />
      <RelatedSection
        key={`articles-${key}`}
        id={`articles-${id}`}
        title={t("相关文章")}
        items={links}
        articles
      />
    </>
  );
}

function RelatedSection({
  id,
  title,
  items,
  articles,
}: {
  id: string;
  title: string;
  items: { id: string; title: string; href: string; reason: string }[];
  articles?: boolean;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  return (
    <aside
      className="glossary-footnotes"
      aria-labelledby={id}
      data-articles={articles || undefined}
      data-glossary-footnotes
    >
      <header>
        <Icon name="book" />
        <h2 id={id}>{title}</h2>
      </header>
      <ul>
        {items
          .slice(0, expanded ? undefined : 6)
          .map(({ id, title, reason, href }) => (
            <li key={id}>
              <AppLink
                href={href}
                localize={false}
                aria-label={`${articles ? title : t("打开术语：{title}", { title })} · ${reason}`}
              >
                <strong title={title}>{title}</strong>
                <span title={reason}>{reason}</span>
                <Icon name="chevron" />
              </AppLink>
            </li>
          ))}
      </ul>
      {items.length > 6 && (
        <Button
          className={glossary.showMore}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? t("收起")
            : t("查看全部 {count} 条", { count: items.length })}
        </Button>
      )}
    </aside>
  );
}

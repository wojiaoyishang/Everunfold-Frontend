"use client";

import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePublicAccount } from "@/core/auth/use-public-account";
import {
  readRelatedGlossaryTerms,
  type RelatedTerm,
} from "@/core/contracts/glossary";
import { glossaryEditHref, glossaryTermPath } from "@/core/glossary/routes";
import { relationLabel } from "@/core/glossary/relation-labels";
import { glossaryTriggerSelector } from "@/core/shortcodes/glossary";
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

const GlossaryTooltips = lazy(() => import("../components/glossary-tooltips"));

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
  const key = `${baseUrl}:${locale}:${id}`;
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
  if (result?.key !== key || !result.terms.length) return null;
  return <RelatedSection key={key} id={`related-${id}`} terms={result.terms} />;
}

function RelatedSection({ id, terms }: { id: string; terms: RelatedTerm[] }) {
  const t = useT();
  const catalog = useLanguageCatalog();
  const root = useRef<HTMLUListElement>(null);
  const popupId = useId();
  const [expanded, setExpanded] = useState(false);
  const popups = useMemo(
    () =>
      Object.fromEntries(
        terms.map((term) => [
          term.id,
          { kind: "term" as const, slug: term.slug },
        ]),
      ),
    [terms],
  );
  const items = terms.flatMap((term) => {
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
  if (!items.length) return null;
  return (
    <aside
      className="glossary-footnotes"
      aria-labelledby={id}
      data-glossary-footnotes
    >
      <header>
        <Icon name="book" />
        <h2 id={id}>{t("相关术语")}</h2>
      </header>
      <ul ref={root}>
        {items
          .slice(0, expanded ? undefined : 6)
          .map(({ id, title, reason, href }) => (
            <li key={id}>
              <AppLink
                href={href}
                localize={false}
                data-glossary-popup={id}
                data-glossary-title={title}
                aria-controls={popupId}
                aria-haspopup="dialog"
                aria-expanded={false}
                aria-label={`${t("打开术语：{title}", { title })} · ${reason}`}
              >
                <strong>{title}</strong>
                <span>{reason}</span>
                <Icon name="chevron" />
              </AppLink>
            </li>
          ))}
      </ul>
      <Suspense fallback={null}>
        <GlossaryTooltips
          root={root}
          triggerSelector={glossaryTriggerSelector}
          popupId={popupId}
          authoredPopups={popups}
          preserveNativeClick
        />
      </Suspense>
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

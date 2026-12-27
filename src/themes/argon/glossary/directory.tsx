"use client";
import { glossaryTermPath } from "@/core/glossary/routes";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";

import type { GlossaryContract } from "@/core/contracts/glossary";
import { loadGlossaryIndex } from "@/core/glossary/runtime";
import { UiText, useLanguageCatalog, useLocale } from "@/core/i18n/provider";
import { AppLink } from "../components/navigation-link";
import { PagePresentation, useRouteState } from "../components/route-state";
import { Icon } from "../components/icon";
import { useReaderBaseUrl } from "../components/reader-data";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../components/ui/loading-skeleton";
import styles from "./glossary.module.css";

type Index = NonNullable<GlossaryContract["public_index"]["data"]>;

export function GlossaryDirectory() {
  const baseUrl = useReaderBaseUrl();
  const { locale } = useLocale();
  const catalog = useLanguageCatalog();
  const { site } = useRouteState();
  const [result, setResult] = useState<{
    baseUrl: string;
    locale: string;
    index: Index | null;
  } | null>(null);
  const current =
    result?.baseUrl === baseUrl && result.locale === locale ? result : null;
  const index = current?.index;
  useEffect(() => {
    let active = true;
    void loadGlossaryIndex(baseUrl, locale)
      .then((value) => {
        if (active) setResult({ baseUrl, locale, index: value });
      })
      .catch(() => {
        if (active) setResult({ baseUrl, locale, index: null });
      });
    return () => {
      active = false;
    };
  }, [baseUrl, locale]);
  const tag =
    useSearchParams()
      .get("tag")
      ?.normalize("NFKC")
      .trim()
      .replace(/\s+/gu, " ") ?? "";
  const all = index?.terms ?? [];
  const terms = tag
    ? all.filter((term) =>
        term.tags?.some((name) => name.toLowerCase() === tag.toLowerCase()),
      )
    : all;
  const counts = new Map<string, { label: string; count: number }>();
  for (const term of all)
    for (const name of term.tags ?? []) {
      const key = name.toLowerCase();
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { label: name, count: 1 });
    }
  const popular = [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);
  if (
    tag &&
    !popular.some((item) => item.label.toLowerCase() === tag.toLowerCase())
  )
    popular.unshift({ label: tag, count: terms.length });
  return (
    <>
      <PagePresentation site={site} id="glossary" />
      <header className={`surface ${styles.heading}`}>
        <div>
          <span className={styles.kicker}>
            <Icon name="book" />
            <UiText text="术语表" />
          </span>
          <h1>
            <UiText text="散落在故事里的名词" />
          </h1>
          <p>
            <UiText text="浏览公开词条；需要按标题、别名或说明查找，请使用站内搜索。" />
          </p>
        </div>
        {index && popular.length > 0 && (
          <div className={styles.tags}>
            <AppLink href="/glossary" aria-current={!tag ? "page" : undefined}>
              <UiText text="全部" />
            </AppLink>
            {popular.map(({ label, count }) => (
              <AppLink
                key={label}
                href={`/glossary?tag=${encodeURIComponent(label)}`}
                aria-current={
                  label.toLowerCase() === tag.toLowerCase() ? "page" : undefined
                }
              >
                #{label} · {count}
              </AppLink>
            ))}
          </div>
        )}
      </header>
      {!current && (
        <LoadingSkeleton
          label="正在读取术语…"
          variant="list"
          className={styles.grid}
        >
          {[0, 1, 2].map((slot) => (
            <div
              key={slot}
              className={`surface ${styles.card} ${styles.placeholderCard}`}
            >
              <SkeletonShape kind="block" className={styles.termThumbnail} />
              <div className={styles.cardText}>
                <SkeletonShape
                  style={{
                    inlineSize: "min(9rem, 55%)",
                    blockSize: "1.05rem",
                    marginBlock: "0.2rem 0.8rem",
                  }}
                />
                <SkeletonShape style={{ inlineSize: "min(32rem, 86%)" }} />
              </div>
              <Icon name="chevron" />
            </div>
          ))}
        </LoadingSkeleton>
      )}
      {current && !index && (
        <div className={`surface ${styles.state}`} role="alert">
          <Icon name="cloud-off" />
          <UiText text="术语表暂时不可用，正文阅读不受影响。" />
        </div>
      )}
      {index && terms.length > 0 && (
        <div className={styles.grid}>
          {terms.map((term) => (
            <AppLink
              className={`surface ${styles.card}`}
              href={glossaryTermPath(term, catalog) ?? term.path}
              localize={false}
              key={term.id}
            >
              <span className={styles.termThumbnail} aria-hidden="true">
                {term.feature_image ? (
                  <Image
                    src={term.feature_image.webp || term.feature_image.original}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 48px, 64px"
                    unoptimized
                  />
                ) : (
                  <Icon name="book" />
                )}
              </span>
              <div className={styles.cardText}>
                <h2>{term.title}</h2>
                {term.summary.trim() && <p>{term.summary}</p>}
                {term.aliases.length > 0 && (
                  <small>
                    <UiText
                      text="别名：{aliases}"
                      values={{ aliases: term.aliases.join(" · ") }}
                    />
                  </small>
                )}
              </div>
              <Icon name="chevron" />
            </AppLink>
          ))}
        </div>
      )}
      {index && terms.length === 0 && (
        <div className={`surface ${styles.state}`}>
          <Icon name="book" />
          <UiText text={tag ? "没有匹配此标签的术语" : "还没有发布术语"} />
        </div>
      )}
    </>
  );
}

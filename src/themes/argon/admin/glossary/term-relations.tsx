"use client";

import { useState } from "react";
import type { GlossaryRelation } from "@/core/contracts/glossary";
import { useTermRelations } from "@/core/glossary/use-relations";
import { relationLabel, articleLabel } from "@/core/glossary/relation-labels";
import { useArticlePreview } from "@/core/glossary/use-article-preview";
import type { TermFields } from "@/core/glossary/term-draft";
import { useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Button, TextField } from "../../components/ui/primitives";
import { LoadingSkeleton } from "../../components/ui/loading-skeleton";
import styles from "./term-relations.module.css";

type EditorProps = {
  termId: string;
  fields: TermFields;
  onChange: (patch: Partial<TermFields>) => void;
  disabled: boolean;
};

export function TermArticlesEditor(props: EditorProps) {
  const t = useT();
  const [query, setQuery] = useState("");
  const { preview, candidates, failed, reload } = useArticlePreview(
    props.termId,
    props.fields,
    query.trim(),
  );
  const articles = new Map(
    [...(preview?.articles ?? []), ...(preview?.excluded ?? [])].map((item) => [
      item.id,
      item.title,
    ]),
  );
  return (
    <RelationList
      {...props}
      article
      query={query}
      setQuery={setQuery}
      failed={failed}
      reload={reload}
      choices={props.fields.article_relations ?? []}
      titles={articles}
      candidates={candidates?.map((item) => ({ ...item, caption: item.path }))}
      recommendations={preview?.articles.map((item) => ({
        ...item,
        caption: articleLabel(item, t),
      }))}
    />
  );
}

export function TermRelationsEditor(props: EditorProps) {
  const { termId, fields } = props;
  const t = useT();
  const [query, setQuery] = useState("");
  const { catalog, preview, failed, reload } = useTermRelations(termId, fields);
  const choices = fields.relations ?? [];
  const targets = new Map(choices.map((edge) => [edge.target_id, edge.mode]));
  const language = fields.language ?? "*";
  const compatible = (lang: string) =>
    language === "*" || lang === "*" || lang === language;
  const needle = query.trim().normalize("NFKC").toLocaleLowerCase();
  const candidates = needle
    ? catalog
        ?.filter(
          (term) =>
            term.id !== termId &&
            compatible(term.language) &&
            targets.get(term.id) !== "include" &&
            [term.title, term.slug, ...term.aliases].some((text) =>
              text.normalize("NFKC").toLocaleLowerCase().includes(needle),
            ),
        )
        .slice(0, 8)
    : [];
  return (
    <RelationList
      {...props}
      query={query}
      setQuery={setQuery}
      failed={failed}
      reload={reload}
      choices={choices}
      titles={
        new Map(
          catalog
            ?.filter((term) => compatible(term.language))
            .map((item) => [item.id, item.title]),
        )
      }
      candidates={candidates?.map((term) => ({
        ...term,
        caption: `${term.language} · /${term.slug}`,
      }))}
      recommendations={
        catalog
          ? preview
              ?.filter((term) => compatible(term.language))
              .map((term) => ({ ...term, caption: relationLabel(term, t) }))
          : undefined
      }
    />
  );
}

type Row = { id: string; title: string; caption: string };
function RelationList({
  article,
  query,
  setQuery,
  choices,
  titles,
  candidates,
  recommendations,
  failed,
  reload,
  onChange,
  disabled,
}: EditorProps & {
  article?: boolean;
  query: string;
  setQuery: (value: string) => void;
  choices: GlossaryRelation[];
  titles: Map<string, string>;
  candidates?: Row[];
  recommendations?: Row[];
  failed: boolean;
  reload: () => void;
}) {
  const t = useT();
  const targets = new Map(choices.map((edge) => [edge.target_id, edge.mode]));
  const matches = candidates?.filter(
    (item) => targets.get(item.id) !== "include",
  );
  const manual = choices.filter((edge) => edge.mode === "include");
  const excluded = choices.filter((edge) => edge.mode === "exclude");
  const automatic =
    recommendations?.filter((item) => !targets.has(item.id)) ?? [];
  const full = choices.length >= 100;

  function change(id: string, mode?: GlossaryRelation["mode"]) {
    const relations = choices.filter((edge) => edge.target_id !== id);
    if (mode) relations.push({ target_id: id, mode });
    onChange(article ? { article_relations: relations } : { relations });
    if (mode === "include") setQuery("");
  }

  function row(
    id: string,
    title: string,
    caption: string,
    action: string,
    mode?: GlossaryRelation["mode"],
  ) {
    return (
      <li key={id}>
        <span>
          <strong>{title}</strong>
          <small>{caption}</small>
        </span>
        <Button
          className="admin-button"
          aria-label={`${action} · ${title}`}
          disabled={disabled || (!!mode && full && !targets.has(id))}
          onClick={() => change(id, mode)}
        >
          {action}
        </Button>
      </li>
    );
  }

  function choice({ target_id: id, mode }: GlossaryRelation) {
    const title = titles.get(id);
    const caption = title
      ? mode === "include"
        ? t("手动关联")
        : t("已排除")
      : t("当前不可见");
    return row(
      id,
      title ?? id,
      caption,
      mode === "include" ? t("移除") : t("恢复"),
    );
  }
  return (
    <div className={styles.relations}>
      <label className="admin-search">
        <Icon name="search" />
        <TextField
          type="search"
          aria-label={article ? t("搜索关联文章") : t("搜索关联术语")}
          placeholder={
            article
              ? t("搜索公开文章的标题或路径")
              : t("搜索已发布的标题、别名或路径")
          }
          maxLength={120}
          value={query}
          disabled={disabled}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") event.preventDefault();
            if (event.key === "Escape" && query) {
              event.stopPropagation();
              setQuery("");
            }
          }}
        />
      </label>
      {full && <p>{t("已达到 100 条手动关联或排除的上限。")}</p>}
      {failed && (
        <p role="alert">
          {article ? t("关联文章读取失败。") : t("关联术语读取失败。")}{" "}
          <Button className="admin-button" onClick={reload}>
            {t("重试")}
          </Button>
        </p>
      )}
      {query.trim() &&
        matches &&
        (matches.length ? (
          <ul className={styles.results}>
            {matches.map((term) =>
              row(term.id, term.title, term.caption, t("添加"), "include"),
            )}
          </ul>
        ) : (
          <p role="status">
            {article
              ? t("没有匹配的可添加文章。")
              : t("没有匹配的可添加词条。")}
          </p>
        ))}
      {!recommendations && !failed ? (
        <LoadingSkeleton
          label={article ? "正在读取关联文章…" : "正在读取关联术语…"}
        />
      ) : manual.length || automatic.length ? (
        <ul>
          {manual.map(choice)}
          {automatic.map((term) =>
            row(term.id, term.title, term.caption, t("排除"), "exclude"),
          )}
        </ul>
      ) : (
        !failed && <p>{article ? t("暂无关联文章。") : t("暂无关联术语。")}</p>
      )}
      {excluded.length > 0 && (
        <details>
          <summary>
            {t("已排除 {count} 条", { count: excluded.length })}
          </summary>
          <ul>{excluded.map(choice)}</ul>
        </details>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import type { GlossaryRelation } from "@/core/contracts/glossary";
import { useTermRelations } from "@/core/glossary/use-relations";
import { relationLabel } from "@/core/glossary/relation-labels";
import type { TermFields } from "@/core/glossary/term-draft";
import { useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Button, TextField } from "../../components/ui/primitives";
import { LoadingSkeleton } from "../../components/ui/loading-skeleton";
import styles from "./term-relations.module.css";

export function TermRelationsEditor({
  termId,
  fields,
  onChange,
  disabled,
}: {
  termId: string;
  fields: TermFields;
  onChange: (patch: Partial<TermFields>) => void;
  disabled: boolean;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const { catalog, preview, failed, reload } = useTermRelations(termId, fields);
  const choices = fields.relations ?? [];
  const targets = new Map(choices.map((edge) => [edge.target_id, edge.mode]));
  const terms = new Map(catalog?.map((term) => [term.id, term]));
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
  const manual = choices.filter((edge) => edge.mode === "include");
  const excluded = choices.filter((edge) => edge.mode === "exclude");
  const automatic =
    preview?.filter(
      (term) => !targets.has(term.id) && compatible(term.language),
    ) ?? [];
  const full = choices.length >= 100;

  function change(id: string, mode?: GlossaryRelation["mode"]) {
    const relations = choices.filter((edge) => edge.target_id !== id);
    if (mode) relations.push({ target_id: id, mode });
    onChange({ relations });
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
    const term = terms.get(id);
    const caption =
      term && compatible(term.language)
        ? mode === "include"
          ? t("手动关联")
          : t("已排除")
        : t("当前不可见");
    return row(
      id,
      term?.title ?? id,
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
          aria-label={t("搜索关联术语")}
          placeholder={t("搜索已发布的标题、别名或路径")}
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
          {t("关联术语读取失败。")}{" "}
          <Button className="admin-button" onClick={reload}>
            {t("重试")}
          </Button>
        </p>
      )}
      {needle &&
        candidates &&
        (candidates.length ? (
          <ul className={styles.results}>
            {candidates.map((term) =>
              row(
                term.id,
                term.title,
                `${term.language} · /${term.slug}`,
                t("添加"),
                "include",
              ),
            )}
          </ul>
        ) : (
          <p role="status">{t("没有匹配的可添加词条。")}</p>
        ))}
      {(!catalog || !preview) && !failed ? (
        <LoadingSkeleton label="正在读取关联术语…" />
      ) : manual.length || automatic.length ? (
        <ul>
          {manual.map(choice)}
          {automatic.map((term) =>
            row(
              term.id,
              term.title,
              relationLabel(term, t),
              t("排除"),
              "exclude",
            ),
          )}
        </ul>
      ) : (
        !failed && <p>{t("暂无关联术语。")}</p>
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

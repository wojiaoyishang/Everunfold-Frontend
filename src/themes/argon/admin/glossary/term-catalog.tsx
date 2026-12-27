"use client";

import { useState } from "react";
import { UiText } from "@/core/i18n/provider";
import type { GlossaryContract } from "@/core/contracts/glossary";
import type { useTermCatalog } from "@/core/glossary/use-term-catalog";
import { Icon } from "../../components/icon";
import { Button, Form, TextField } from "../../components/ui/primitives";
import { AdminActionButton } from "../components/action-button";
import { AdminLoadingState } from "../components/loading-state";
import { MediaPreview } from "../media/media-preview";
import styles from "./glossary.module.css";

export const statusMeta = {
  draft: { label: "草稿", icon: "edit", tone: "neutral" },
  published: { label: "已发布", icon: "check", tone: "positive" },
  archived: { label: "已归档", icon: "archive", tone: "warning" },
} as const;

type Status = GlossaryContract["query"]["status"];

export function TermCatalog({
  listing,
  selectedId,
  disabled,
  onEdit,
  status,
  setStatus,
  setAppliedSearch,
  setAppliedTag,
}: {
  listing: ReturnType<typeof useTermCatalog>;
  selectedId?: string;
  disabled: boolean;
  onEdit: (id: string) => void;
  status: Status;
  setStatus: (value: Status) => void;
  setAppliedSearch: (value: string) => void;
  setAppliedTag: (value: string) => void;
}) {
  const { catalog, loading, error: catalogError, reload } = listing;
  const [search, setSearch] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const items = catalog?.items ?? [];
  return (
    <section className={`admin-panel ${styles.catalog}`} aria-label="术语目录">
      <header className={styles.catalogHeader}>
        <div>
          <span className="admin-eyebrow">
            <UiText text="术语目录" />
          </span>
          <h2>
            <UiText text="已维护词条" />
          </h2>
        </div>
        <div className={styles.catalogActions}>
          {catalog && !loading && !catalogError && (
            <span className="admin-badge">
              {catalog.total} <UiText text="项" />
            </span>
          )}
          <Button
            className="admin-icon-button"
            aria-label="刷新术语目录"
            title="刷新术语目录"
            disabled={loading}
            onClick={reload}
          >
            <Icon name="refresh" busy={loading} />
          </Button>
        </div>
      </header>
      <div className={styles.catalogTools}>
        <Form
          className={styles.search}
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedSearch(search.trim());
            setAppliedTag(tagSearch.trim());
          }}
        >
          <label className="admin-search">
            <Icon name="search" />
            <TextField
              type="search"
              aria-label="搜索术语"
              placeholder="标题、路径或说明"
              maxLength={200}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <AdminActionButton type="submit" icon="search">
            <UiText text="搜索" />
          </AdminActionButton>
        </Form>
        <label className="admin-search">
          <Icon name="search" />
          <TextField
            type="search"
            aria-label="按标签筛选"
            placeholder="按标签筛选"
            maxLength={80}
            value={tagSearch}
            onChange={(event) => {
              setTagSearch(event.target.value);
              if (!event.target.value) setAppliedTag("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                setAppliedTag(tagSearch.trim());
              }
            }}
            onBlur={() => setAppliedTag(tagSearch.trim())}
          />
        </label>
        <div
          className={`admin-draft-tabs ${styles.filters}`}
          aria-label="术语状态"
        >
          {(["all", "draft", "published", "archived"] as const).map((value) => (
            <Button
              key={value}
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
            >
              <UiText
                text={value === "all" ? "全部" : statusMeta[value].label}
              />
            </Button>
          ))}
        </div>
      </div>
      {catalogError && (
        <p className="admin-settings-message is-error" role="alert">
          <UiText text="暂时无法读取术语目录，请刷新重试。" />
        </p>
      )}
      <div className={styles.list} aria-busy={loading}>
        {loading && !catalog ? (
          <div className="admin-draft-empty" role="status">
            <AdminLoadingState label="正在读取术语…" />
          </div>
        ) : null}
        {!loading && !catalogError && items.length === 0 ? (
          <div className="admin-draft-empty">
            <Icon name="glossary" />
            <h2>
              <UiText text="还没有匹配的术语" />
            </h2>
            <p>
              <UiText text="新建词条后，正文中命中的文字会自动出现提示。" />
            </p>
          </div>
        ) : null}
        {items.map((item) => {
          const meta = statusMeta[item.status];
          const featureImage =
            item.feature_image?.webp || item.feature_image?.original;
          return (
            <Button
              key={item.id}
              className={styles.row}
              aria-current={selectedId === item.id ? "true" : undefined}
              disabled={disabled}
              onClick={() => onEdit(item.id)}
            >
              <span
                className={styles.rowGlyph}
                data-has-image={Boolean(featureImage)}
              >
                {featureImage ? (
                  <MediaPreview
                    url={featureImage}
                    kind="image"
                    label={item.title}
                  />
                ) : (
                  <Icon name="glossary" />
                )}
              </span>
              <span className={styles.rowCopy}>
                <span className={styles.rowHeading}>
                  <strong>{item.title}</strong>
                  <span
                    className="admin-badge admin-status-badge"
                    data-tone={meta.tone}
                  >
                    <Icon name={meta.icon} />
                    <UiText text={meta.label} />
                  </span>
                </span>
                <small>/glossary/{item.slug}</small>
                {!!item.tags?.length && (
                  <small>{item.tags.map((tag) => `#${tag}`).join("  ")}</small>
                )}
              </span>
              <Icon name="chevron" />
            </Button>
          );
        })}
      </div>
    </section>
  );
}

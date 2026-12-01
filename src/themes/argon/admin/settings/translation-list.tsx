"use client";

import type { TranslationCatalogEntry } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Button, TextField } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
import styles from "./translations.module.css";

export type ScopeFilter = TranslationCatalogEntry["scope"] | "all";
export type TranslationStatus =
  "all" | "custom" | "missing" | "fallback" | "stale";

export type TranslationRow = {
  item: TranslationCatalogEntry;
  current: string;
  state: "custom" | "fallback" | "missing";
};

export function TranslationToolbar({
  scope,
  locale,
  status,
  search,
  languageOptions,
  scopeOptions,
  onScope,
  onLocale,
  onStatus,
  onSearch,
}: {
  scope: ScopeFilter;
  locale: string;
  status: TranslationStatus;
  search: string;
  scopeOptions: { value: ScopeFilter; label: string }[];
  languageOptions: {
    value: string;
    label: string;
    flag?: string;
  }[];
  onScope: (value: ScopeFilter) => void;
  onLocale: (value: string) => void;
  onStatus: (value: TranslationStatus) => void;
  onSearch: (value: string) => void;
}) {
  return (
    <div className={styles.filters}>
      <div className={styles.filter}>
        <span className={styles.fieldLabel}>
          <UiText text="翻译范围" />
        </span>
        <Select
          programOptions
          name="translation-scope"
          label="翻译范围"
          value={scope}
          options={scopeOptions}
          onValueChange={(value) => onScope(value as ScopeFilter)}
        />
      </div>
      <div className={styles.filter}>
        <span className={styles.fieldLabel}>
          <UiText text="翻译语言" />
        </span>
        <Select
          programOptions
          name="translation-locale"
          label="翻译语言"
          value={locale}
          options={languageOptions}
          onValueChange={onLocale}
        />
      </div>
      <div className={styles.filter}>
        <span className={styles.fieldLabel}>
          <UiText text="翻译状态" />
        </span>
        <Select
          programOptions
          name="translation-status"
          label="翻译状态"
          value={status}
          options={[
            { value: "all", label: "全部" },
            { value: "custom", label: "已自定义" },
            { value: "missing", label: "未翻译" },
            { value: "fallback", label: "使用回退" },
            { value: "stale", label: "原文已变化" },
          ]}
          onValueChange={(value) => onStatus(value as TranslationStatus)}
        />
      </div>
      <div className={styles.filter}>
        <span className={styles.fieldLabel}>
          <UiText text="搜索" />
        </span>
        <label className="admin-search">
          <Icon name="search" />
          <TextField
            type="search"
            aria-label="搜索翻译字符串"
            placeholder="原文、消息键或当前翻译"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
          />
        </label>
      </div>
    </div>
  );
}

export function TranslationProgress({
  translated,
  fallback,
  missing,
}: {
  translated: number;
  fallback: number;
  missing: number;
}) {
  const t = useT();
  const total = translated + fallback + missing;
  const percent = (value: number) => (total ? (value / total) * 100 : 0);
  const translatedPercent = percent(translated);
  const fallbackPercent = percent(fallback);
  const missingPercent = Math.max(0, 100 - translatedPercent - fallbackPercent);
  const percentLabel = (value: number) =>
    value > 0 && value < 0.1 ? "<0.1" : String(Math.round(value * 10) / 10);
  return (
    <div className={styles.progressPanel}>
      <div className={styles.progressHeading}>
        <strong>
          <UiText text="翻译进度" />
        </strong>
        <span>
          {percentLabel(translatedPercent)}% · {total}
        </span>
      </div>
      <div
        className={styles.progressTrack}
        role="progressbar"
        aria-label={t(
          "已翻译 {translated}%，默认翻译 {fallback}%，未翻译 {missing}%",
          {
            translated: translatedPercent,
            fallback: fallbackPercent,
            missing: missingPercent,
          },
        )}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={translatedPercent}
      >
        <span
          data-kind="translated"
          data-empty={translated === 0 || undefined}
          style={{ width: `${translatedPercent}%` }}
        />
        <span
          data-kind="fallback"
          data-empty={fallback === 0 || undefined}
          style={{ width: `${fallbackPercent}%` }}
        />
        <span
          data-kind="missing"
          data-empty={missing === 0 || undefined}
          style={{ width: `${missingPercent}%` }}
        />
      </div>
      <div className={styles.progressLegend}>
        <span data-kind="translated">
          <i />
          <UiText text="已翻译" />
          <b>{translated}</b>
        </span>
        <span data-kind="fallback">
          <i />
          <UiText text="默认翻译" />
          <b>{fallback}</b>
        </span>
        <span data-kind="missing">
          <i />
          <UiText text="未翻译" />
          <b>{missing}</b>
        </span>
      </div>
    </div>
  );
}

export function TranslationTable({
  rows,
  activeItem,
  compact = false,
  onOpen,
}: {
  rows: TranslationRow[];
  activeItem?: Pick<TranslationCatalogEntry, "scope" | "key">;
  compact?: boolean;
  onOpen: (item: TranslationCatalogEntry) => void;
}) {
  const t = useT();
  return (
    <div className={`${styles.list} ${compact ? styles.compactList : ""}`}>
      <div className={styles.columns} aria-hidden="true">
        <span>
          <UiText text="翻译键名" />
        </span>
        <span>
          <UiText text="原文" />
        </span>
        <span>
          <UiText text="译文" />
        </span>
      </div>
      <div className={styles.rows}>
        {rows.map(({ item, current, state }) => {
          const active =
            item.key === activeItem?.key && item.scope === activeItem.scope;
          return (
            <Button
              type="button"
              className={styles.rowButton}
              aria-label={t("编辑翻译：{key}", { key: item.key })}
              aria-current={active ? "true" : undefined}
              data-active={active || undefined}
              key={`${item.scope}:${item.key}`}
              onClick={() => onOpen(item)}
            >
              <span className={styles.keyCell} data-label={t("翻译键名")}>
                <code>{item.key}</code>
                <span className="admin-badge">{item.owner}</span>
              </span>
              <span className={styles.originalCell} data-label={t("原文")}>
                {item.source}
              </span>
              <span className={styles.translationCell} data-label={t("译文")}>
                <span
                  className={styles.translationValue}
                  data-empty={current ? undefined : true}
                >
                  {current || t("暂无译文")}
                </span>
                <small>
                  <Icon
                    name={
                      state === "custom"
                        ? "check"
                        : state === "fallback"
                          ? "chevron"
                          : "edit"
                    }
                  />
                  {state === "custom" ? (
                    <UiText text="已自定义" />
                  ) : state === "fallback" ? (
                    <UiText text="基础文本" />
                  ) : (
                    <UiText text="未翻译" />
                  )}
                </small>
              </span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}

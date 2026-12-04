"use client";

import type { TranslationCatalogEntry } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Button, TextField } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
import styles from "./translations.module.css";

export type ScopeFilter = TranslationCatalogEntry["scope"] | "all";
export type TranslationStatus =
  "all" | "custom" | "default" | "missing" | "fallback" | "stale";

export type TranslationRow = {
  item: TranslationCatalogEntry;
  current: string;
  state: Exclude<TranslationStatus, "all" | "stale">;
  stale: boolean;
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
            { value: "missing", label: "缺译" },
            { value: "default", label: "沿用默认" },
            { value: "fallback", label: "跨语言回退" },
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

const statusLabels = {
  custom: "站点覆盖",
  default: "沿用默认",
  fallback: "跨语言回退",
  missing: "缺译",
} satisfies Record<TranslationRow["state"], string>;

export function TranslationProgress({
  custom,
  default: builtIn,
  fallback,
  missing,
}: Record<TranslationRow["state"], number>) {
  const t = useT();
  const total = custom + builtIn + fallback + missing;
  const percent = total ? (custom / total) * 100 : 0;
  return (
    <div className={styles.progressPanel}>
      <div className={styles.progressHeading}>
        <strong>
          <UiText text="站点覆盖" /> {custom} / {total}
        </strong>
        <span>
          <UiText text="缺译" /> {missing}
        </span>
      </div>
      {total > 0 && (
        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-label={t("站点覆盖")}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={custom}
        >
          <span
            data-kind="translated"
            data-empty={!custom || undefined}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
      <div className={styles.progressLegend}>
        <span>
          <UiText text="沿用默认" /> <b>{builtIn}</b>
        </span>
        <span>
          <UiText text="跨语言回退" /> <b>{fallback}</b>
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
        {rows.map(({ item, current, state, stale }) => {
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
                  {state === "default" && current === item.source
                    ? ""
                    : current || t("暂无译文")}
                </span>
                <small>
                  <Icon
                    name={
                      state === "custom"
                        ? "check"
                        : state === "missing"
                          ? "edit"
                          : "chevron"
                    }
                  />
                  <UiText text={statusLabels[state]} />
                  {stale && (
                    <>
                      {" "}
                      · <UiText text="原文已变化" />
                    </>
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

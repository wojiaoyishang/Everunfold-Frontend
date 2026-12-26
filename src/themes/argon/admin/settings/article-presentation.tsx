"use client";

import type { ArticleDisplayPreferences } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import { TextField } from "../../components/ui/primitives";
import { ReorderList } from "../../components/ui/reorder-list";
import { Select } from "../../components/ui/select";
import { SettingsText, SettingsToggle } from "./shared";

export const articleMeta = [
  ["author", "作者"],
  ["published", "发布时间"],
  ["updated", "更新时间"],
  ["words", "字数"],
  ["reading", "预计阅读时间"],
  ["comments", "评论数"],
  ["views", "浏览量"],
] as const;

const coverPositions = [
  { value: "above", label: "标题背景" },
  { value: "below", label: "标题下方" },
  { value: "hidden", label: "隐藏封面" },
] as const;
const relatedMethods = [
  { value: "both", label: "按标签和分类" },
  { value: "tag", label: "按标签" },
  { value: "category", label: "按分类" },
  { value: "recent", label: "最近发布" },
] as const;

export function ArticlePresentationSettings({
  value,
  onChange,
}: {
  value: Required<ArticleDisplayPreferences>;
  onChange: (patch: Partial<ArticleDisplayPreferences>) => void;
}) {
  const t = useT();
  const order = [
    ...value.meta_order,
    ...articleMeta
      .map(([key]) => key)
      .filter((key) => !value.meta_order.includes(key)),
  ];
  const labels = Object.fromEntries(articleMeta);
  return (
    <>
      <SettingsToggle
        settingId="host.settings-article.show_updated"
        label="显示更新时间"
        value={value.show_updated}
        onChange={(show_updated) => onChange({ show_updated })}
      />
      <SettingsToggle
        settingId="host.settings-article.show_toc"
        label="显示文章目录"
        value={value.show_toc}
        onChange={(show_toc) => onChange({ show_toc })}
      />
      <SettingsToggle
        settingId="host.settings-article.show_reader"
        label="允许沉浸阅读"
        value={value.show_reader}
        onChange={(show_reader) => onChange({ show_reader })}
      />
      <div className="admin-settings-field">
        <p>
          <UiText text="文章信息顺序" />
        </p>
        <ReorderList
          label={t("文章信息顺序")}
          items={order.map((id) => ({ id, label: t(labels[id] ?? id) }))}
          onChange={(meta_order) => onChange({ meta_order })}
        />
      </div>
      <div className="admin-settings-two-col">
        <div className="admin-settings-field">
          <label htmlFor="article-cover-position">
            <UiText text="文章封面位置" />
          </label>
          <Select
            id="article-cover-position"
            name="article-cover-position"
            label="文章封面位置"
            programOptions
            value={value.cover_position}
            options={[...coverPositions]}
            onValueChange={(position) => {
              const option = coverPositions.find(
                ({ value }) => value === position,
              );
              if (option) onChange({ cover_position: option.value });
            }}
          />
        </div>
        <div className="admin-settings-field">
          <label htmlFor="related-method">
            <UiText text="推荐文章依据" />
          </label>
          <Select
            id="related-method"
            name="related-method"
            label="推荐文章依据"
            programOptions
            value={value.related_basis}
            options={[...relatedMethods]}
            onValueChange={(method) => {
              const option = relatedMethods.find(
                ({ value }) => value === method,
              );
              if (option) onChange({ related_basis: option.value });
            }}
          />
        </div>
      </div>
      <div className="admin-settings-two-col">
        {(
          [
            ["han_per_minute", "每分钟汉字数", 50, 2000],
            ["words_per_minute", "每分钟单词数", 30, 1500],
            ["stale_days", "过时提醒天数", 0, 3650],
          ] as const
        ).map(([key, label, min, max]) => (
          <div className="admin-settings-field" key={key}>
            <label htmlFor={`article-${key}`}>
              <UiText text={label} />
            </label>
            <TextField
              id={`article-${key}`}
              aria-describedby={
                key === "stale_days" ? "article-stale-hint" : undefined
              }
              type="number"
              min={min}
              max={max}
              value={value[key]}
              onChange={(event) => {
                const n = event.currentTarget.valueAsNumber;
                if (Number.isInteger(n)) onChange({ [key]: n });
              }}
            />
            {key === "stale_days" && (
              <small id="article-stale-hint">
                <UiText text="填 0 关闭过时提醒。" />
              </small>
            )}
          </div>
        ))}
        <div className="admin-settings-field">
          <label htmlFor="article-stale-basis">
            <UiText text="过时提醒起算时间" />
          </label>
          <Select
            id="article-stale-basis"
            name="article-stale-basis"
            label="过时提醒起算时间"
            programOptions
            value={value.stale_basis}
            options={[
              { value: "updated", label: "更新时间" },
              { value: "published", label: "发布时间" },
            ]}
            onValueChange={(basis) => {
              if (basis === "updated" || basis === "published")
                onChange({ stale_basis: basis });
            }}
          />
        </div>
      </div>
      <SettingsText
        settingId="host.settings-article.afterword"
        label="文章文末附加内容"
        value={value.afterword}
        multiline
        maxLength={2000}
        onChange={(afterword) => onChange({ afterword })}
      />
    </>
  );
}

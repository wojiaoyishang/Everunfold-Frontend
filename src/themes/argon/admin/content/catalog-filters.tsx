"use client";
import { useId, useState, type ReactNode } from "react";
import { UiText, useLanguageCatalog, useT } from "@/core/i18n/provider";
import type { useDraftCatalog } from "@/core/content-management/use-draft-catalog";
import { Select } from "../../components/ui/select";
import { Button } from "../../components/ui/primitives";
import { ActionPopover } from "../../components/ui/action-popover";
import { DateTimeField } from "../../components/ui/date-time-field";
import { Icon } from "../../components/icon";
import styles from "./draft-list.module.css";

type Catalog = ReturnType<typeof useDraftCatalog>;

export const draftStatuses = [
  { value: "all", label: "全部" },
  { value: "draft", label: "草稿" },
  { value: "published", label: "已发布" },
  { value: "scheduled", label: "待定时发布" },
  { value: "failed", label: "定时失败" },
  { value: "trash", label: "回收站" },
] as const;

const orderFields = [
  { value: "updated_at", label: "最近修改" },
  { value: "created_at", label: "创建时间" },
  { value: "published_at", label: "发布时间" },
  { value: "title", label: "标题" },
] as const;

export function CatalogLanguageSelect({
  language,
  onChange,
}: {
  language: Catalog["language"];
  onChange: Catalog["setLanguage"];
}) {
  const id = useId();
  const t = useT();
  const { languages } = useLanguageCatalog();
  return (
    <Select
      name={`${id}-language`}
      label="内容语言筛选"
      value={language}
      options={[
        { value: "__all", label: t("全部语言") },
        ...languages.map((item) => ({ value: item.code, label: item.name })),
      ]}
      onValueChange={onChange}
    />
  );
}

export function CatalogFilters({
  catalog,
  selectionAction,
}: {
  catalog: Catalog;
  selectionAction?: ReactNode;
}) {
  const id = useId(),
    t = useT();
  const [open, setOpen] = useState(false);
  const f = catalog.filters;
  const count = [
    catalog.status !== "all",
    f.language,
    f.author_id,
    f.category,
    f.tag,
    f.updated_from,
    f.updated_to,
  ].filter(Boolean).length;
  const order =
    orderFields.find(({ value }) => value === f.order_by) ?? orderFields[0];
  return (
    <div className={styles.filters}>
      <div className={styles.filterHeading}>
        <Button
          className={`admin-button ${styles.filterToggle}`}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          <Icon name="sliders" />
          <UiText text="筛选条件" />
          {count > 0 && <span className={styles.count}>{count}</span>}
          <Icon name={open ? "up" : "down"} />
        </Button>
        <ActionPopover
          className={`admin-button ${styles.sortTrigger}`}
          panelClassName={styles.sortPanel}
          label={`${t("排序字段")} · ${t(order.label)} · ${t(f.direction === "asc" ? "升序" : "降序")}`}
          triggerContent={
            <>
              <Icon name={f.direction === "asc" ? "up" : "down"} />
              <UiText text={order.label} />
              <Icon name="chevron" />
            </>
          }
        >
          {() => (
            <>
              <label>
                <UiText text="排序字段" />
                <Select
                  name={`${id}-sort`}
                  label="排序字段"
                  programOptions
                  value={order.value}
                  options={[...orderFields]}
                  onValueChange={(value) =>
                    catalog.update({ order_by: value as typeof f.order_by })
                  }
                />
              </label>
              <label>
                <UiText text="排序方向" />
                <Select
                  name={`${id}-direction`}
                  label="排序方向"
                  programOptions
                  value={f.direction ?? "desc"}
                  options={[
                    { value: "desc", label: "降序" },
                    { value: "asc", label: "升序" },
                  ]}
                  onValueChange={(value) =>
                    catalog.update({
                      direction: value === "asc" ? "asc" : "desc",
                    })
                  }
                />
              </label>
            </>
          )}
        </ActionPopover>
        {selectionAction}
      </div>
      <div className={styles.expand} data-open={open} id={id} inert={!open}>
        <div>
          <div className={styles.filterGrid}>
            <label className={styles.compactField}>
              <UiText text="内容状态" />
              <Select
                name={`${id}-status`}
                label="内容状态"
                programOptions
                value={catalog.status}
                options={[...draftStatuses]}
                onValueChange={(value) =>
                  catalog.setStatus(value as Catalog["status"])
                }
              />
            </label>
            <label className={styles.compactField}>
              <UiText text="内容语言筛选" />
              <CatalogLanguageSelect
                language={catalog.language}
                onChange={catalog.setLanguage}
              />
            </label>
            <label>
              <UiText text="作者" />
              <Select
                name={`${id}-author`}
                label="作者筛选"
                value={f.author_id ?? ""}
                options={[
                  { value: "", label: t("全部作者") },
                  ...(catalog.result?.authors ?? []).map((author) => ({
                    value: author.id,
                    label: author.name,
                  })),
                ]}
                onValueChange={(value) =>
                  catalog.update({ author_id: value || null })
                }
              />
            </label>
            {(["category", "tag"] as const).map((kind) => (
              <label key={kind}>
                <UiText text={kind === "category" ? "分类" : "标签"} />
                <Select
                  disabled={!catalog.terms}
                  name={`${id}-${kind}`}
                  label={kind === "category" ? "分类筛选" : "标签筛选"}
                  value={f[kind] ?? ""}
                  options={[
                    {
                      value: "",
                      label: t(kind === "category" ? "全部分类" : "全部标签"),
                    },
                    ...(catalog.terms?.terms ?? [])
                      .filter((term) => term.kind === kind)
                      .map((term) => ({ value: term.name, label: term.name })),
                  ]}
                  onValueChange={(value) =>
                    catalog.update({ [kind]: value || null })
                  }
                />
              </label>
            ))}
            {catalog.termsFailed && (
              <div className="admin-draft-message" role="alert">
                <span>
                  <UiText text="分类和标签暂时无法读取。" />
                </span>
                <Button className="admin-button" onClick={catalog.retryTerms}>
                  <UiText text="重试" />
                </Button>
              </div>
            )}
            <label>
              <UiText text="修改时间起" />
              <DateTimeField
                label="修改时间起"
                value={f.updated_from}
                onValueChange={(value) =>
                  catalog.update({ updated_from: value })
                }
              />
            </label>
            <label>
              <UiText text="修改时间止" />
              <DateTimeField
                label="修改时间止"
                value={f.updated_to}
                onValueChange={(value) => catalog.update({ updated_to: value })}
              />
            </label>
            <Button className="admin-button" onClick={catalog.clearFilters}>
              <Icon name="undo" />
              <UiText text="重置筛选" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

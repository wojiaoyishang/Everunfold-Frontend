"use client";
import { Fragment, useRef, useState } from "react";
import { UiText, useT } from "@/core/i18n/provider";
import type {
  ContentTypeDefinition,
  DraftListItem,
} from "@/core/contracts/content-admin";
import { useDraftCatalog } from "@/core/content-management/use-draft-catalog";
import { usePublicationReceipts } from "@/core/content-management/use-publication-receipts";
import { Button, Form, TextField } from "../../components/ui/primitives";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { Icon } from "../../components/icon";
import { AdminPageHeading } from "../components/page-heading";
import { AdminPagination } from "../components/admin-pagination";
import { AdminPageSize } from "../components/admin-page-size";
import { RouteLink } from "../../components/ui/route-link";
import { BatchEditor } from "./batch-editor";
import { Checkbox } from "../../components/ui/checkbox";
import { AdminActionButton } from "../components/action-button";
import { QuickEditor } from "./quick-editor";
import {
  CatalogFilters,
  CatalogLanguageSelect,
  draftStatuses,
} from "./catalog-filters";
import { ContentSync } from "./content-sync";
import { DraftActionDialog } from "./draft-action-dialog";
import { DraftListRow } from "./draft-list-row";
import styles from "./draft-list.module.css";
import { useAdminAccount } from "@/core/admin/account-context";
import { can, canEditDraft } from "@/core/accounts/permissions";

const columns = ["标题", "作者", "分类", "标签", "评论", "日期", "操作"];

function DraftRowsSkeleton({
  writable,
  selecting,
  isNote,
}: {
  writable: boolean;
  selecting: boolean;
  isNote: boolean;
}) {
  return (
    <LoadingSkeleton
      label="正在读取内容…"
      variant="list"
      className={styles.table}
    >
      <div className={styles.headers}>
        {columns.map((label) => (
          <span key={label}>
            <UiText text={label} />
          </span>
        ))}
      </div>
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          className={styles.row}
          data-note={isNote || undefined}
          data-selecting={selecting || undefined}
        >
          <div className={styles.titleCell}>
            {writable && (
              <span className={styles.rowCheckbox}>
                <SkeletonShape kind="block" style={{ width: 18, height: 18 }} />
              </span>
            )}
            <SkeletonShape kind="block" className={styles.cover} />
            <div className={styles.titleText}>
              <SkeletonShape kind="line" style={{ width: "62%" }} />
              {!isNote && (
                <SkeletonShape
                  kind="line"
                  className={styles.excerpt}
                  style={{ width: "83%" }}
                />
              )}
            </div>
          </div>
          {[
            styles.author,
            styles.terms,
            styles.terms,
            styles.comments,
            styles.date,
          ].map((cell, index) => (
            <div key={index} className={cell}>
              <SkeletonShape
                kind="line"
                style={{
                  width: index === 3 ? "1.4em" : "4em",
                  maxWidth: "100%",
                }}
              />
            </div>
          ))}
          <div className={styles.actions}>
            <SkeletonShape
              kind="block"
              style={{ width: writable ? "6em" : "3em", height: 29 }}
            />
          </div>
        </div>
      ))}
    </LoadingSkeleton>
  );
}

export function DraftList({ type }: { type: ContentTypeDefinition }) {
  const catalog = useDraftCatalog(type);
  const user = useAdminAccount();
  const writable = can(user, "content:write");
  const t = useT();
  const [action, setAction] = useState<DraftListItem | null>(null);
  const [quick, setQuick] = useState<string | null>(null);
  const quickTrigger = useRef<HTMLElement | null>(null);
  const [multiSelect, setMultiSelect] = useState(false);
  const [notice, setNotice] = useState("");
  const data = catalog.result;
  const trash = catalog.status === "trash";
  const receipts = usePublicationReceipts(trash ? [] : (data?.items ?? []));
  const signature = JSON.stringify([
    catalog.filters,
    catalog.appliedSearch,
    catalog.page,
    data?.items.map((item) => [item.id, item.revision, item.collaboration_seq]),
  ]);
  const [selection, setSelection] = useState<{
    signature: string;
    ids: string[];
  }>({ signature, ids: [] });
  if (selection.signature !== signature) setSelection({ signature, ids: [] });
  const selectable =
    data?.items.filter((item) => canEditDraft(user, item)) ?? [];
  const selected =
    selection.signature === signature
      ? selection.ids.filter((id) => selectable.some((item) => item.id === id))
      : [];
  const selecting = writable && (multiSelect || selected.length > 0);
  const allSelected =
    !!selectable.length && selected.length === selectable.length;
  const unavailable = catalog.loading || !catalog.compatible;
  const select = (ids: string[]) => setSelection({ signature, ids });
  const closeQuick = () => {
    setQuick(null);
    quickTrigger.current?.focus();
  };
  const [batch, setBatch] = useState<{
    rows: DraftListItem[];
    mode: "edit" | "trash" | "restore";
  } | null>(null);
  const openBatch = (mode: "edit" | "trash" | "restore") =>
    setBatch({
      rows: selectable.filter((item) => selected.includes(item.id)),
      mode,
    });
  const selectionCount = (
    <span role="status">
      <UiText text="已选 {count} 组" values={{ count: selected.length }} />
    </span>
  );
  const batchActions = (
    <div className={styles.batchActions}>
      {selectionCount}
      {!trash && (
        <AdminActionButton
          icon="edit"
          tone="accent"
          disabled={unavailable}
          onClick={() => openBatch("edit")}
        >
          <UiText text="批量编辑" />
        </AdminActionButton>
      )}
      <AdminActionButton
        icon={trash ? "undo" : "trash"}
        tone={trash ? "neutral" : "danger"}
        disabled={unavailable}
        onClick={() => openBatch(trash ? "restore" : "trash")}
      >
        <UiText text={trash ? "恢复草稿" : "移至回收站"} />
      </AdminActionButton>
    </div>
  );
  return (
    <>
      <AdminPageHeading
        title={type.label}
        action={
          writable && (
            <RouteLink
              className="admin-button admin-button-primary"
              href={`/admin/content/${type.id}/new`}
              showPending
            >
              <Icon name="plus" />
              <UiText text="新建" />
              <UiText text={type.label} />
            </RouteLink>
          )
        }
      />
      <section
        className={`admin-draft-collection ${styles.collection}`}
        aria-label={`${type.label}列表`}
      >
        <div className={`admin-draft-list-toolbar ${styles.toolbar}`}>
          <div
            className={`admin-draft-tabs ${styles.statusTabs}`}
            aria-label={t("内容状态")}
          >
            {draftStatuses.map(({ value, label }) => (
              <Button
                key={value}
                aria-pressed={catalog.status === value}
                onClick={() => catalog.setStatus(value)}
              >
                {value === "trash" && <Icon name="trash" />}
                <UiText text={label} />
              </Button>
            ))}
          </div>
          <Form
            className={`admin-draft-search ${styles.search}`}
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              catalog.submitSearch();
            }}
          >
            <div className={styles.searchLanguage}>
              <CatalogLanguageSelect
                language={catalog.language}
                onChange={catalog.setLanguage}
              />
            </div>
            <TextField
              type="search"
              aria-label={t("搜索")}
              value={catalog.search}
              placeholder={t("标题、正文、作者、分类或标签")}
              maxLength={200}
              onChange={(event) => catalog.setSearch(event.target.value)}
            />
            <Button type="submit" className="admin-button">
              <UiText text="搜索" />
            </Button>
            <Button
              className={`admin-icon-button ${styles.refresh}`}
              title="刷新列表"
              aria-label="刷新列表"
              disabled={catalog.loading}
              onClick={catalog.refresh}
            >
              <Icon name="refresh" busy={catalog.loading} />
            </Button>
          </Form>
        </div>
        <CatalogFilters
          catalog={catalog}
          selectionAction={
            writable && (
              <div className={styles.selectionToggle}>
                <Button
                  className="admin-button"
                  aria-pressed={selecting}
                  disabled={!selecting && (unavailable || !selectable.length)}
                  onClick={() => {
                    setMultiSelect(!selecting);
                    if (selecting) select([]);
                  }}
                >
                  <Icon name={selecting ? "check" : "checklist"} />
                  <UiText text={selecting ? "完成" : "多选"} />
                </Button>
              </div>
            )
          }
        />
        {writable && (
          <div
            className={styles.batchToolbar}
            data-selecting={selecting || undefined}
          >
            <label>
              <Checkbox
                aria-label={t("选择本页")}
                checked={allSelected}
                ref={(input) => {
                  if (input)
                    input.indeterminate = selected.length > 0 && !allSelected;
                }}
                disabled={unavailable || !selectable.length}
                onChange={() =>
                  select(allSelected ? [] : selectable.map((item) => item.id))
                }
              />
              <UiText text="选择本页" />
            </label>
            {selected.length > 0 && (
              <div className={styles.desktopBatch}>{batchActions}</div>
            )}
          </div>
        )}
        {catalog.error && (
          <div className="admin-draft-message" role="alert">
            <span>
              <UiText text={catalog.error} />
            </span>
            <Button className="admin-button" onClick={catalog.refresh}>
              <UiText text="重试" />
            </Button>
          </div>
        )}
        {notice && (
          <p className="admin-draft-notice" role="status" key={notice}>
            <Icon name="check" />
            {notice}
          </p>
        )}
        <div
          className={`admin-draft-list ${styles.list}`}
          aria-busy={Boolean(data) && catalog.loading}
        >
          {!data && catalog.loading && !catalog.error ? (
            <DraftRowsSkeleton
              writable={writable}
              selecting={selecting}
              isNote={type.id === "shuoshuo"}
            />
          ) : !data ? (
            <div className="admin-draft-empty" role="status">
              <Icon name="cloud-off" />
              <p>
                <UiText text="暂时无法读取内容" />
              </p>
            </div>
          ) : data.items.length === 0 ? (
            <div className="admin-draft-empty">
              <Icon name={trash ? "trash" : "edit"} />
              <h2>
                {catalog.appliedSearch ? (
                  <UiText text="没有找到相关内容" />
                ) : trash ? (
                  <UiText text="回收站是空的" />
                ) : (
                  `还没有${type.label}草稿`
                )}
              </h2>
              <p>
                {catalog.appliedSearch ? (
                  <UiText text="试试其他关键词。" />
                ) : trash ? (
                  <UiText text="删除的内容会保留在这里。" />
                ) : (
                  <UiText text="写下第一段文字，从这里开始。" />
                )}
              </p>
            </div>
          ) : (
            <div
              className={styles.table}
              role="table"
              aria-label={`${type.label}条目`}
            >
              <div className={styles.headers} role="row">
                {columns.map((label) => (
                  <span role="columnheader" key={label}>
                    <UiText text={label} />
                  </span>
                ))}
              </div>
              {data.items.map((item) => (
                <Fragment key={item.id}>
                  <DraftListRow
                    receipt={receipts.get(item)}
                    receiptLoading={receipts.loading}
                    item={item}
                    type={type}
                    trash={trash}
                    disabled={unavailable}
                    selected={selected.includes(item.id)}
                    selecting={selecting}
                    onSelect={() =>
                      select(
                        selected.includes(item.id)
                          ? selected.filter((id) => id !== item.id)
                          : [...selected, item.id],
                      )
                    }
                    onQuick={(trigger) => {
                      quickTrigger.current = trigger;
                      setQuick(item.id);
                    }}
                    onAction={() =>
                      trash
                        ? setBatch({ rows: [item], mode: "restore" })
                        : setAction(item)
                    }
                  />
                  {quick === item.id && !trash && (
                    <QuickEditor
                      item={item}
                      type={type}
                      terms={catalog.terms?.terms ?? []}
                      onClose={closeQuick}
                      onSaved={() => {
                        closeQuick();
                        setNotice("修改已保存到草稿，前台保持已发布版本。");
                        catalog.refresh();
                      }}
                    />
                  )}
                </Fragment>
              ))}
            </div>
          )}
        </div>
        {selected.length > 0 && (
          <div className={styles.compactBatch}>{batchActions}</div>
        )}
        <footer className={`admin-draft-list-footer ${styles.listFooter}`}>
          <AdminPageSize size={catalog.pageSize} onChange={catalog.setPageSize}>
            <span className={styles.footerLabel} role="status">
              {data && `${data.total} 份${trash ? "已回收内容" : "内容"}`}
              {catalog.appliedSearch && (
                <>
                  {" "}
                  · “{catalog.appliedSearch}”
                  <Button
                    className={styles.clearSearch}
                    onClick={catalog.clearSearch}
                  >
                    <UiText text="清除搜索" />
                  </Button>
                </>
              )}
            </span>
          </AdminPageSize>
          <AdminPagination
            page={catalog.page}
            pages={Math.max(
              1,
              Math.ceil((data?.total ?? 0) / catalog.pageSize),
            )}
            disabled={catalog.loading}
            onChange={catalog.setPage}
          />
        </footer>
      </section>
      {(user.role === "admin" ||
        user.permissions?.["content:publish"] === "all") && (
        <ContentSync
          key={`${catalog.status}-${data?.items.map((item) => item.revision).join("-")}`}
        />
      )}
      {batch && (
        <BatchEditor
          {...batch}
          onClose={() => setBatch(null)}
          onSaved={() => {
            setBatch(null);
            select([]);
            setNotice(
              batch.mode === "edit"
                ? "批量修改已保存到草稿。"
                : batch.mode === "trash"
                  ? "内容已移至回收站"
                  : "内容已恢复到草稿",
            );
            catalog.refresh();
          }}
        />
      )}
      {action && (
        <DraftActionDialog
          key={action.id}
          item={action}
          onClose={() => {
            setAction(null);
            catalog.refresh();
          }}
          onDone={() => {
            setNotice(
              action.status === "trash"
                ? "内容已恢复到草稿"
                : "内容已移至回收站",
            );
            setAction(null);
            catalog.refresh();
          }}
        />
      )}
    </>
  );
}

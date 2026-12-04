"use client";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import { useEffect, useState } from "react";
import type { ManagedPageSummary } from "@/core/contracts/pages";
import { readManagedPages, removeManagedPage } from "@/core/contracts/pages";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import { pagesFailure } from "@/core/pages/failure";
import { UiText, useT } from "@/core/i18n/provider";
import { Button, TextField } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
import { RouteLink } from "../../components/ui/route-link";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Icon } from "../../components/icon";
import { AdminPageHeading } from "../components/page-heading";
import { AdminPagination } from "../components/admin-pagination";
import { AdminPageSize } from "../components/admin-page-size";
import { useAdminPageSize } from "@/core/browser/admin-page-size";
import styles from "./pages.module.css";
import { PageEnabledControl } from "./enabled-control";
import { PageLanguageMenu } from "./language-menu";
import { usePluginRuntime } from "@/core/plugins/runtime/context";
import { usePageAction } from "./feedback";

export function ManagedPagesDirectory({
  initialType = "",
}: {
  initialType?: string;
}) {
  const { baseUrl, csrfToken } = useAdminRequest(),
    actor = useAdminAccount(),
    t = useT();
  const [items, setItems] = useState<ManagedPageSummary[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"active" | "trash">("active");
  const [type, setType] = useState(initialType);
  const [page, setPage] = useState(1);
  const { pageSize, setPageSize } = useAdminPageSize("pages");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<ManagedPageSummary | null>(null);
  const restore = target?.archived === true;
  const canRemove = can(actor, "pages:write") && can(actor, "pages:publish");
  const action = usePageAction();
  const { catalog } = usePluginRuntime();
  useEffect(() => {
    const controller = new AbortController();
    void readManagedPages(baseUrl, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) {
          setItems(response.data.items);
          setError("");
          setLoading(false);
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          setError(pagesFailure(failure));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [baseUrl, refresh, catalog?.revision]);
  const types = new Map(items.map((row) => [row.type_id, row.type_title]));
  if (type && !types.has(type)) types.set(type, type);
  const rows = items.filter(
    (row) =>
      (filter === "trash" ? row.archived : !row.archived) &&
      (!type || row.type_id === type) &&
      `${row.title} ${row.path} ${row.type_title} ${(row.translations?.members ?? []).map((m) => `${m.title} ${m.path} ${m.language}`).join(" ")}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * pageSize;
  return (
    <>
      <AdminPageHeading
        title="页面"
        action={
          can(actor, "pages:write") && (
            <RouteLink
              href="/admin/pages/new"
              className="admin-button admin-button-primary"
            >
              <Icon name="plus" />
              <UiText text="新建页面" />
            </RouteLink>
          )
        }
      />
      <section className="account-card">
        <div className={styles.toolbar}>
          <nav className={styles.tabs} aria-label={t("页面状态")}>
            {(
              [
                ["active", "全部"],
                ["trash", "回收站"],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  setPage(1);
                }}
              >
                <UiText text={label} />
              </Button>
            ))}
          </nav>
          <Select
            className={styles.typeFilter}
            name="page-type-filter"
            label="按页面类型筛选"
            value={type}
            options={[
              { value: "", label: t("所有类型") },
              ...Array.from(types, ([value, label]) => ({
                value,
                label: t(label),
              })),
            ]}
            onValueChange={(value) => {
              setType(value);
              setPage(1);
            }}
          />
          <RouteLink href="/admin/pages/types" className="admin-button">
            <UiText text="页面类型与模板" />
          </RouteLink>
          <div className={styles.search}>
            <TextField
              type="search"
              aria-label={t("搜索页面")}
              placeholder={t("搜索标题或路径…")}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
            <Button
              className="admin-button"
              onClick={() => {
                setError("");
                setLoading(true);
                setRefresh((value) => value + 1);
              }}
            >
              <UiText text="刷新" />
            </Button>
          </div>
        </div>
        {rows.slice(start, start + pageSize).map((row) => (
          <div className={styles.row} key={row.id}>
            <span className={styles.pageIcon}>
              <Icon name={row.source === "registered" ? "grid" : "code"} />
            </span>
            <div className={styles.rowInfo}>
              <RouteLink
                href={"/admin/pages/" + row.id}
                className={styles.title}
              >
                {row.title}
              </RouteLink>
              <span>{row.path}</span>
            </div>
            <div className={styles.badges}>
              <span className="admin-badge">
                <UiText text={row.type_title} />
              </span>
              {row.archived && (
                <span className="admin-badge">
                  <UiText text="回收站" />
                </span>
              )}
              {row.has_unapplied_changes && (
                <span className="admin-badge">
                  <UiText text="未应用的草稿" />
                </span>
              )}
              {!row.available && (
                <span className="admin-badge">
                  <UiText text="实现未就绪" />
                </span>
              )}
            </div>
            <div className={styles.rowActions}>
              {row.translations && (
                <PageLanguageMenu group={row.translations} current={row.id} />
              )}
              {!row.archived && (
                <PageEnabledControl
                  page={row}
                  disabled={loading}
                  onChanged={() => {
                    setLoading(true);
                    setRefresh((value) => value + 1);
                  }}
                />
              )}
              <RouteLink
                href={"/admin/pages/" + row.id}
                className="admin-button"
              >
                <Icon
                  name={
                    can(actor, "pages:write") && !row.archived ? "edit" : "eye"
                  }
                />
                <UiText
                  text={
                    can(actor, "pages:write") && !row.archived
                      ? "编辑页面"
                      : "查看"
                  }
                />
              </RouteLink>
              {canRemove && (
                <Button
                  className="admin-icon-button"
                  title={t(row.archived ? "恢复页面" : "移到回收站")}
                  aria-label={t(
                    row.archived ? "恢复 {title}" : "删除 {title}",
                    {
                      title: row.title,
                    },
                  )}
                  disabled={loading || action.busy}
                  onClick={() => {
                    action.clearDialogError();
                    setTarget(row);
                  }}
                >
                  <Icon name={row.archived ? "undo" : "trash"} />
                </Button>
              )}
            </div>
          </div>
        ))}
        {loading && <AdminLoadingState label="正在读取页面…" />}
        {!loading && !error && !rows.length && (
          <p className={styles.empty}>
            <UiText text={query ? "没有找到匹配的页面。" : "暂无页面。"} />
          </p>
        )}
        {!loading && error && (
          <div className={styles.empty} role="alert">
            <span>{error}</span>{" "}
            <Button
              className="admin-button"
              onClick={() => {
                setError("");
                setLoading(true);
                setRefresh((value) => value + 1);
              }}
            >
              <UiText text="重试" />
            </Button>
          </div>
        )}
        {!loading && !error && (
          <footer className={styles.directoryFooter}>
            <AdminPageSize
              size={pageSize}
              onChange={(size) => {
                if (size === pageSize) return;
                setPageSize(size);
                setPage(1);
              }}
            >
              <span role="status">
                <UiText text="{count} 个页面" values={{ count: rows.length }} />
              </span>
            </AdminPageSize>
            {pages > 1 && (
              <AdminPagination
                page={currentPage}
                pages={pages}
                disabled={loading}
                onChange={setPage}
              />
            )}
          </footer>
        )}
      </section>
      <ConfirmDialog
        open={Boolean(target)}
        title={restore ? "恢复此页面？" : "将页面移到回收站？"}
        description={
          restore
            ? "源码与配置将恢复，页面保持停用。"
            : "页面将停用，已保存的内容和配置可从回收站恢复。"
        }
        confirmLabel={restore ? "恢复页面" : "移到回收站"}
        intent={restore ? undefined : "danger"}
        onCancel={() => setTarget(null)}
        busy={action.busy}
        error={action.dialogError}
        onConfirm={() =>
          action.runInDialog(async (signal) => {
            const input = {
              id: target!.id,
              expected_revision: target!.revision,
              restore,
            };
            await removeManagedPage(
              baseUrl,
              { ...input, operation_id: action.operation(input) },
              csrfToken,
              { signal },
            );
          })
        }
        onConfirmed={() => {
          action.notify(
            restore ? "页面已恢复。" : "页面已移到回收站。",
            "success",
          );
          setTarget(null);
          setLoading(true);
          setRefresh((value) => value + 1);
        }}
      />
    </>
  );
}

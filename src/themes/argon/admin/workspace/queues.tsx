"use client";
import { useEffect, useState, type ReactNode } from "react";
import { canEditDraft } from "@/core/accounts/permissions";
import { useAdminAccount } from "@/core/admin/account-context";
import { contentType } from "@/core/content-management/registry";
import { adminDateTime } from "@/core/date-time";
import { UiText } from "@/core/i18n/provider";
import { useDocumentAwareRouter } from "@/core/navigation/document-mode";
import { deliveryErrorLabel } from "@/core/nodes/delivery";
import { listQueryHref } from "@/core/navigation/list-query";
import { useContentQueue, useWorkspace } from "@/core/operations/use-data";
import {
  contentQueueLabels,
  type ContentQueueStatus,
} from "@/core/workspace/registry";
import { Icon } from "../../components/icon";
import { LanguageLabel } from "../../components/language-label";
import { Button } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { AdminPagination } from "../components/admin-pagination";
import { AdminLoadingState } from "../components/loading-state";
import { AdminPageHeading } from "../components/page-heading";
import styles from "./workspace.module.css";

function QueueLayout({
  title,
  total,
  loading,
  error,
  refresh,
  children,
}: {
  title: string;
  total: number | null;
  loading: boolean;
  error: string;
  refresh: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <AdminPageHeading
        title={title}
        action={
          <div className={styles.toolbar}>
            <RouteLink href="/admin" className="admin-button">
              <Icon name="arrow-left" />
              <UiText text="返回工作台" />
            </RouteLink>
            <Button
              className="admin-button"
              disabled={loading}
              onClick={refresh}
            >
              <Icon name="refresh" busy={loading} />
              <UiText text="刷新" />
            </Button>
          </div>
        }
      />
      <section className={styles.queuePanel} aria-busy={loading}>
        {error ? (
          <p role="alert">
            <UiText text={error} />
          </p>
        ) : total === null ? (
          <AdminLoadingState label="正在读取待办…" compact />
        ) : (
          <>
            <p className={styles.queueSummary}>
              <UiText
                text="当前筛选内共 {count} 条"
                values={{ count: total }}
              />
            </p>
            {total ? (
              children
            ) : (
              <p>
                <UiText text="暂无待处理项目" />
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}

export function ContentQueue({
  status,
  page,
}: {
  status: ContentQueueStatus;
  page: number;
}) {
  const user = useAdminAccount();
  const router = useDocumentAwareRouter();
  const { data, error, loading, refresh } = useContentQueue(status, page);
  const pages = data
    ? Math.max(1, Math.ceil(data.total / data.page_size))
    : null;
  useEffect(() => {
    if (pages !== null && page > pages)
      router.replace(listQueryHref(window.location.href, { page: pages }), {
        scroll: false,
      });
  }, [page, pages, router]);
  return (
    <QueueLayout
      title={contentQueueLabels[status]}
      total={data?.total ?? null}
      loading={loading}
      error={error}
      refresh={refresh}
    >
      <ul className={styles.queue}>
        {data?.items.map((item) => {
          const editable = canEditDraft(user, item);
          const scheduled = status === "scheduled" ? item.scheduled_for : null;
          const stamp = scheduled ?? item.updated_at;
          return (
            <li key={item.id}>
              <RouteLink
                className={styles.queueTitle}
                href={`/admin/content/${item.type_id}/${item.id}/${editable ? "edit" : "preview"}`}
              >
                {item.title || item.preview || <UiText text="无标题" />}
              </RouteLink>
              <div className={styles.queueMeta}>
                <UiText
                  text={contentType(item.type_id)?.label ?? item.type_id}
                />
                <LanguageLabel code={item.language} />
                <time dateTime={stamp}>
                  <UiText text={scheduled ? "定时发布时间" : "更新时间"} />{" "}
                  {adminDateTime(stamp)}
                </time>
              </div>
              {status === "failed" && item.schedule_error && (
                <span>{item.schedule_error}</span>
              )}
            </li>
          );
        })}
      </ul>
      {pages !== null && pages > 1 && (
        <AdminPagination
          page={page}
          pages={pages}
          disabled={loading}
          onChange={(next) =>
            router.push(listQueryHref(window.location.href, { page: next }), {
              scroll: false,
            })
          }
        />
      )}
    </QueueLayout>
  );
}

const resourceNames = {
  "public-content": "公开内容",
  "public-settings": "站点设置",
  "cache-policy": "节点策略",
} as const;

export function DeliveryQueue() {
  const { data, error, loading, refresh } = useWorkspace();
  const [requestedPage, setPage] = useState(1);
  const items = data?.failed_delivery_items ?? [];
  const pages = Math.max(1, Math.ceil(items.length / 20));
  const page = Math.min(requestedPage, pages);
  return (
    <QueueLayout
      title="同步待重试"
      total={data?.failed_deliveries ?? null}
      loading={loading}
      error={
        error ||
        (data && data.failed_deliveries == null ? "同步记录暂时无法读取。" : "")
      }
      refresh={refresh}
    >
      <ul className={styles.queue}>
        {items.slice((page - 1) * 20, page * 20).map((item) => (
          <li key={item.node_id + "/" + item.resource}>
            <strong>
              {item.node_id} · <UiText text={resourceNames[item.resource]} />
            </strong>
            <div className={styles.queueMeta}>
              <span>
                <UiText text="版本" /> {item.revision}
              </span>
              <span>
                {item.attempts} <UiText text="次尝试" />
              </span>
            </div>
            <span>
              <UiText text={deliveryErrorLabel(item.error)} />
            </span>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <AdminPagination page={page} pages={pages} onChange={setPage} />
      )}
      <RouteLink className="admin-button" href="/admin/settings/nodes">
        <UiText text="节点状态与维护" />
        <Icon name="arrow" />
      </RouteLink>
    </QueueLayout>
  );
}

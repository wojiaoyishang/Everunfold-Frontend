"use client";
import { inspectPublication } from "@/core/content-management/publication-events";

import type {
  DraftDetail,
  PublicationReceipt,
} from "@/core/contracts/content-admin";
import { receiptStatus } from "@/core/content-management/publication-receipts";
import { usePublicationReceipts } from "@/core/content-management/use-publication-receipts";
import { UiText, useT } from "@/core/i18n/provider";
import { adminDateTime } from "@/core/date-time";
import { ActionPopover } from "../../components/ui/action-popover";
import { Button } from "../../components/ui/primitives";
import { Icon } from "../../components/icon";
import { cacheStatusLabels } from "../components/content-cache-card";
import styles from "./publication-status.module.css";

const labels = {
  checking: "确认同步中",
  unknown: "同步待确认",
  private: "暂无公开副本",
  empty: "未启用同步节点",
  failed: "同步失败",
  unconfigured: "节点未配置",
  synced: "已同步",
  pending: "同步中",
  unqueued: "待安排同步",
};

export function ReceiptLabel({
  receipt,
  loading,
}: {
  receipt?: PublicationReceipt;
  loading: boolean;
}) {
  const state = receiptStatus(receipt, loading);
  return (
    <span className={styles.label} data-state={state}>
      <UiText text={labels[state]} />
      {receipt?.published && receipt.total > 0 && (
        <bdi>
          {receipt.applied}/{receipt.total}
        </bdi>
      )}
    </span>
  );
}

export function PublicationStatus({ detail }: { detail: DraftDetail | null }) {
  const t = useT();
  const receipts = usePublicationReceipts(detail ? [detail] : []);
  if (
    !detail?.published_revision ||
    !["article", "shuoshuo"].includes(detail.type_id)
  )
    return null;
  const receipt = receipts.get(detail);
  const status = receiptStatus(receipt, receipts.loading);
  const label = t("节点同步状态");
  return (
    <div className={styles.root}>
      <ActionPopover
        className={styles.trigger}
        label={
          label +
          " · " +
          t(labels[status]) +
          (receipt?.published && receipt.total
            ? " " + receipt.applied + "/" + receipt.total
            : "")
        }
        panelClassName={styles.panel}
        panelWidth={290}
        triggerContent={
          <>
            <span role="status">
              <ReceiptLabel receipt={receipt} loading={receipts.loading} />
            </span>
            <Icon name="chevron-down" />
          </>
        }
      >
        {() => (
          <>
            <div className={styles.heading}>
              <strong>{label}</strong>
              <Button
                onClick={() =>
                  inspectPublication(
                    {
                      id: detail.id,
                      kind:
                        detail.type_id === "article" ? "article" : "shuoshuo",
                    },
                    detail.title,
                  )
                }
              >
                {t("发布记录")}
              </Button>
              <Button
                className="admin-icon-button"
                aria-label={t("刷新状态")}
                disabled={receipts.loading}
                onClick={receipts.refresh}
              >
                <Icon name="refresh" busy={receipts.loading} />
              </Button>
            </div>
            <ReceiptLabel receipt={receipt} loading={receipts.loading} />
            {!!receipt?.nodes?.length && (
              <ul>
                {receipt.nodes.map((node) => (
                  <li key={node.node_id}>
                    <bdi>{node.node_id}</bdi>
                    <span>
                      <UiText text={cacheStatusLabels[node.state]} />
                    </span>
                    {node.state === "applied" && node.acknowledged_at && (
                      <time dateTime={node.acknowledged_at}>
                        {adminDateTime(node.acknowledged_at)}
                      </time>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </ActionPopover>
    </div>
  );
}

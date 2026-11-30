"use client";
import { useId } from "react";
import { useManagedNode } from "@/core/admin/managed-node";
import { useMediaMirror } from "@/core/admin/use-media-mirror";
import { useAdminRequest } from "@/core/admin/account-context";
import type { MediaMirrorNode } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import { AdminLoadingState } from "../components/loading-state";
import { Icon } from "../../components/icon";
import { Button } from "../../components/ui/primitives";
import { Switch } from "../../components/ui/switch";
import styles from "./mirror-sender.module.css";

const readiness = {
  node_disabled: "节点已停用",
  unpaired: "节点尚未配对",
  credential_missing: "节点配对凭据不可用",
  not_installed: "节点未安装接收插件",
  deployment_denied: "节点部署已禁止接收服务",
  disabled: "未启用",
  awaiting_receiver: "等待节点确认策略",
  ready: "接收策略已确认",
} satisfies Record<MediaMirrorNode["readiness"], string>;

export function SenderSettings() {
  const { baseUrl } = useAdminRequest();
  const selected = useManagedNode()?.selected;
  return (
    <MirrorPanel key={`${baseUrl}:${selected ?? ""}`} selected={selected} />
  );
}

function MirrorPanel({ selected }: { selected?: string }) {
  const mirror = useMediaMirror(),
    t = useT(),
    id = useId();
  const { state, busy, readError, actionError, message } = mirror;
  const nodes = state?.nodes.filter((n) => !selected || n.node_id === selected);
  return (
    <section className="admin-settings-section" aria-label={t("媒体同步状态")}>
      {readError && (
        <p role="alert" className="admin-settings-message is-error">
          {readError} <UiText text="将自动重新检测。" />
        </p>
      )}
      {!state && !readError && (
        <AdminLoadingState compact label="正在检测媒体同步…" />
      )}
      {nodes?.length === 0 && (
        <p className="admin-settings-hint">
          <UiText text="当前没有已登记的目标节点。" />
        </p>
      )}
      <div className={styles.fields}>
        {nodes?.map((node) => {
          const enabled = !!state?.sender_enabled && node.receiver_enabled;
          const ready =
            enabled &&
            state?.sender_available &&
            state.delivery_enabled &&
            node.readiness === "ready";
          const canEnable =
            state?.sender_available &&
            !!node.build &&
            node.policy_revision > 0 &&
            ![
              "node_disabled",
              "unpaired",
              "credential_missing",
              "deployment_denied",
            ].includes(node.readiness);
          const status = !state?.sender_available
            ? "后端发送插件未登记或版本不符"
            : enabled && !state.delivery_enabled
              ? "投递任务未就绪"
              : node.readiness !== "ready"
                ? readiness[node.readiness]
                : !enabled
                  ? "未启用"
                  : node.connection === "rejected"
                    ? "接收端拒绝或不支持配对同步"
                    : node.connection === "unreachable"
                      ? "接收端无法连接"
                      : node.connection !== "online"
                        ? "连接尚未确认"
                        : node.queue.failed
                          ? "存在投递失败"
                          : node.queue.pending || node.scan_pending
                            ? "同步中"
                            : node.queue.last_success_at
                              ? "已同步"
                              : "接收端在线，暂无待同步文件";
          return (
            <section
              className={styles.target}
              key={node.node_id}
              aria-labelledby={`${id}-${node.node_id}`}
            >
              <div className={styles.targetHeader}>
                <h2 className={styles.targetTitle} id={`${id}-${node.node_id}`}>
                  <bdi>{node.node_id}</bdi>
                </h2>
                <label className={styles.toggle}>
                  <UiText text="启用媒体同步" />
                  <Switch
                    aria-label={t("启用媒体同步") + " · " + node.node_id}
                    checked={enabled}
                    disabled={
                      busy ||
                      !!readError ||
                      (!enabled && !canEnable) ||
                      !node.build
                    }
                    onCheckedChange={(value) => void mirror.act(node, value)}
                  />
                </label>
              </div>
              <dl className={styles.status}>
                <div>
                  <dt>
                    <UiText text="状态" />
                  </dt>
                  <dd>{t(status)}</dd>
                </div>
                <div>
                  <dt>
                    <UiText text="待投递" />
                  </dt>
                  <dd>{node.queue.pending}</dd>
                </div>
                <div>
                  <dt>
                    <UiText text="失败" />
                  </dt>
                  <dd>{node.queue.failed}</dd>
                </div>
                <div>
                  <dt>
                    <UiText text="最近确认" />
                  </dt>
                  <dd>
                    {node.queue.last_success_at ? (
                      <time dateTime={node.queue.last_success_at}>
                        {new Date(node.queue.last_success_at).toLocaleString()}
                      </time>
                    ) : (
                      t("暂无回执")
                    )}
                  </dd>
                </div>
              </dl>
              <div>
                <Button
                  className="admin-button"
                  disabled={
                    busy ||
                    !!readError ||
                    !ready ||
                    node.connection !== "online"
                  }
                  onClick={() => void mirror.act(node)}
                >
                  <Icon name="refresh" />
                  <UiText text="立即同步" />
                </Button>
              </div>
            </section>
          );
        })}
      </div>
      {actionError && (
        <p role="alert" className="admin-settings-message is-error">
          {actionError}
        </p>
      )}
      {message && (
        <p role="status" className="admin-settings-hint">
          {t(message)}
        </p>
      )}
    </section>
  );
}

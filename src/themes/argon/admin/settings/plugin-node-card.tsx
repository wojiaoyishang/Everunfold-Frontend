"use client";
import { useId, useState } from "react";
import type {
  ExtensionCatalog,
  FrontendPluginInfo,
  InstalledPlugin,
  NodeExtensionInventory,
} from "@/core/contracts/settings";
import {
  hasDeliverySettings,
  nodePluginFields,
  nodePluginState,
  type ManagedPlugin,
} from "@/core/plugins/node-management";
import { useManagedNode } from "@/core/admin/managed-node";
import type { WorkspacePluginAction } from "@/core/admin/workspace-plugin-actions";
import { useAdminAccount } from "@/core/admin/account-context";
import type { usePluginChange } from "@/core/plugins/use-plugin-change";
import { Button } from "../../components/ui/primitives";
import { Switch } from "../../components/ui/switch";
import { UiText, useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { MediaPreview } from "../media/media-preview";
import styles from "./plugins.module.css";
import { PluginDetails } from "./plugin-details";
import { NodeStatusDots, type StatusDot } from "./node-status-dots";

export const kinds = {
  frontend: "前端插件",
  backend: "后端插件",
  paired: "前后端插件",
} as const;
type Props = {
  group: ManagedPlugin;
  catalog: ExtensionCatalog;
  change: ReturnType<typeof usePluginChange>;
  busy: boolean;
  requestRemoteAction?: (request: WorkspacePluginAction) => void;
  preview: string | null;
  plugin: InstalledPlugin;
  node?: NodeExtensionInventory;
  configure: (node: NodeExtensionInventory, plugin: FrontendPluginInfo) => void;
  retry: (node: string) => void;
  recommended: boolean;
  siteSettings: React.ReactNode;
};
export function PluginNodeCard({
  group,
  catalog,
  change,
  busy,
  requestRemoteAction,
  preview,
  plugin,
  node,
  configure,
  retry,
  recommended,
  siteSettings,
}: Props) {
  const t = useT();
  const management = useManagedNode(),
    user = useAdminAccount();
  const [expanded, setExpanded] = useState(false),
    [details, setDetails] = useState(false),
    panel = useId();
  const nodes = [...catalog.nodes].sort(
    (a, b) =>
      Number(b.node_id === management?.selected) -
        Number(a.node_id === management?.selected) ||
      a.node_id.localeCompare(b.node_id),
  );
  const front = [...group.frontend.values()];
  const backend = group.backend,
    global = !!backend && !!catalog.backend_enabled?.includes(backend.id);
  const mutable = user.role === "admin" && !busy;
  const summary = front.length
    ? nodes.map((n) => {
        const states = front.map((p) => nodePluginState(n, p.id));
        return {
          node: n.node_id,
          text: [...new Set(states.map((s) => t(s.status)))].join(" / "),
          detail: states
            .map((state, index) =>
              [
                state.pkg?.title ?? front[index].title,
                t(state.status),
                state.pkg && state.total
                  ? state.done + "/" + state.total + " worker"
                  : "",
              ]
                .filter(Boolean)
                .join(" · "),
            )
            .join("\n"),
          active: states.some((s) => s.confirmed),
          tone: (states.some((s) => s.status === "已启用")
            ? "good"
            : states.some((s) => /失败|不可用/.test(s.status))
              ? "failed"
              : states.some((s) => /等待|加载中|部分/.test(s.status))
                ? "waiting"
                : "muted") as StatusDot["tone"],
        };
      })
    : [];
  return (
    <section className={styles.row}>
      <div className={styles.cardHeader}>
        <div className={styles.summary}>
          <div className={styles.preview}>
            {preview ? (
              <MediaPreview
                url={preview}
                kind="image"
                label={plugin.title}
                fallback={<Icon name="puzzle" />}
              />
            ) : (
              <Icon name="puzzle" />
            )}
          </div>
          <div>
            <div className={styles.cardTitle}>
              <strong>
                {group.id === "core.media-mirror-sender" && front.length
                  ? t("媒体镜像")
                  : plugin.title}
              </strong>
              <span className={styles.origin}>
                <UiText text={kinds[group.kind]} />
              </span>
              {recommended && (
                <span className={styles.recommended}>
                  <UiText text="主题推荐" />
                </span>
              )}
            </div>
            <small>{plugin.description || plugin.id}</small>
          </div>
        </div>
        <div className={styles.cardActions}>
          <Button
            className={styles.detailButton}
            aria-label={t("查看详情") + " · " + plugin.title}
            onClick={() => setDetails(true)}
          >
            <UiText text="详情" />
          </Button>
          <Button
            className={styles.scopeButton}
            aria-expanded={expanded}
            aria-controls={expanded ? panel : undefined}
            aria-label={t("启用范围") + " · " + plugin.title}
            onClick={() => setExpanded((value) => !value)}
          >
            <UiText text="启用范围" />
            <Icon name="chevron" />
          </Button>
        </div>
      </div>
      <div className={styles.scopeSummary}>
        {backend && (
          <small>
            {t("后端全站")} · {t(global ? "已启用" : "未启用")}
          </small>
        )}
        {front.length > 0 && (
          <NodeStatusDots
            summary={t("{enabled} 个已启用 / {total} 个前端", {
              enabled: summary.filter((s) => s.active).length,
              total: summary.length,
            })}
            items={summary.map((s) => ({
              id: s.node,
              label: s.text,
              detail: s.detail,
              tone: s.tone,
            }))}
          />
        )}
      </div>
      {expanded && (
        <div className={styles.nodes} id={panel}>
          {backend && (
            <div className={styles.nodeRow}>
              <div>
                <strong>
                  {group.kind === "paired" ? backend.title + " · " : ""}
                  {t("后端全站")}
                </strong>
                <small>
                  {t(global ? "已启用" : "未启用")} · {backend.version}
                  {backend.author && " · " + backend.author}
                  {!!backend.captcha_providers?.length &&
                    " · " +
                      t("验证码提供方") +
                      " " +
                      backend.captcha_providers.length}
                </small>
              </div>
              <Switch
                checked={global}
                disabled={!mutable || !catalog.backend_in_sync}
                aria-label={backend.title + " · 后端全站"}
                onCheckedChange={(v) =>
                  void change.prepare(backend.title, v, undefined, backend.id)
                }
              />
            </div>
          )}
          {nodes.flatMap((n) =>
            front.map((p) => {
              const s = nodePluginState(n, p.id),
                presence = management?.nodes.find(
                  (v) => v.node_id === n.node_id,
                );
              const online = presence?.state === "online" && !management?.error;
              const upgrade = !!n.policy && !!n.inventory?.management;
              const allowed =
                !s.pkg?.server_entry ||
                !!n.inventory?.management?.server_allowed.includes(p.id);
              const remote =
                management?.pinned && management.selected !== n.node_id;
              const request = (action: WorkspacePluginAction["action"]) => {
                if (!s.pkg) return;
                if (remote) {
                  requestRemoteAction?.({
                    action,
                    targetNode: n.node_id,
                    pluginId: p.id,
                  });
                } else if (action === "configure") {
                  configure(n, s.pkg);
                } else {
                  void change.prepare(p.title, action === "enable", {
                    node: n,
                    packages: [s.pkg],
                  });
                }
              };
              return (
                <div className={styles.nodeRow} key={n.node_id + p.id}>
                  <div>
                    <strong>
                      {n.node_id}
                      {front.length > 1 ? " · " + p.title : ""}
                    </strong>
                    <small>
                      {t(s.status)}
                      {s.pkg && s.total
                        ? " · " + s.done + "/" + s.total + " worker"
                        : ""}
                      {s.pkg ? " · v" + s.pkg.version : ""}
                      {s.status === "部分启用"
                        ? s.service
                          ? " · " + t("接收服务运行中")
                          : " · " + t("界面运行中")
                        : ""}
                      {s.pkg && !allowed && s.status !== "需要部署授权"
                        ? " · " + t("需要部署授权")
                        : ""}
                      {!online && n.reported_at
                        ? " · " +
                          t("最近上报") +
                          " " +
                          new Date(n.reported_at).toLocaleString()
                        : ""}
                    </small>
                  </div>
                  <div className={styles.rowActions}>
                    {remote && !requestRemoteAction ? (
                      <Button
                        className="admin-button"
                        disabled={!online || busy}
                        onClick={() => management.select(n.node_id)}
                      >
                        <UiText text="切换到此节点" />
                      </Button>
                    ) : (
                      <>
                        {s.pkg &&
                        !hasDeliverySettings(s.pkg) &&
                        (nodePluginFields(s.pkg.management, n.policy?.enabled)
                          .length > 0 ||
                          (s.pkg.management?.panel_html &&
                            !s.pkg.management.fields?.length)) ? (
                          <Button
                            className="admin-button"
                            disabled={
                              !mutable || !upgrade || (remote && !online)
                            }
                            onClick={() => request("configure")}
                          >
                            <Icon name="settings" />
                            <UiText text={online ? "配置" : "查看最近配置"} />
                          </Button>
                        ) : null}
                        {s.status === "部分启用" && allowed && s.pkg && (
                          <Button
                            className="admin-button"
                            disabled={!mutable || !online}
                            onClick={() => request("enable")}
                          >
                            <UiText text="完成启用" />
                          </Button>
                        )}
                        {!remote &&
                          (n.delivery_error ||
                            s.status === "重载失败" ||
                            s.status === "等待策略恢复") && (
                            <Button
                              className="admin-button"
                              disabled={!mutable || !online}
                              onClick={() => retry(n.node_id)}
                            >
                              <UiText text="重试" />
                            </Button>
                          )}
                        {s.pkg && (
                          <Switch
                            aria-label={p.title + " · " + n.node_id}
                            checked={s.desired}
                            disabled={
                              !mutable ||
                              !online ||
                              !s.pkg ||
                              !n.enabled ||
                              !upgrade
                            }
                            onCheckedChange={(v) =>
                              request(v ? "enable" : "disable")
                            }
                          />
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            }),
          )}
        </div>
      )}
      {front.some((p) => p.management?.companion && !group.backend) && (
        <small>
          <UiText text="后端配套插件尚未安装" />
        </small>
      )}
      {siteSettings}
      {details && (
        <PluginDetails
          plugin={plugin}
          group={group}
          catalog={catalog}
          node={node}
          preview={preview}
          onClose={() => setDetails(false)}
        />
      )}
    </section>
  );
}

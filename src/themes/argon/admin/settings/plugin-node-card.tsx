"use client";
import { useId, useState } from "react";
import type {
  ExtensionCatalog,
  FrontendPluginInfo,
  InstalledPlugin,
  NodeExtensionInventory,
} from "@/core/contracts/settings";
import {
  nodePluginState,
  type ManagedPlugin,
} from "@/core/plugins/node-management";
import { useManagedNode } from "@/core/admin/managed-node";
import { useAdminAccount } from "@/core/admin/account-context";
import type { usePluginChange } from "@/core/plugins/use-plugin-change";
import { Button } from "../../components/ui/primitives";
import { Switch } from "../../components/ui/switch";
import { UiText, useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { MediaPreview } from "../media/media-preview";
import styles from "./plugins.module.css";

export const kinds = {
  frontend: "前端插件",
  backend: "后端插件",
  paired: "前后端插件",
} as const;
type Props = {
  group: ManagedPlugin;
  catalog: ExtensionCatalog;
  change: ReturnType<typeof usePluginChange>;
  preview: string | null;
  detail: (plugin: InstalledPlugin) => void;
  configure: (node: NodeExtensionInventory, plugin: FrontendPluginInfo) => void;
  retry: (node: string) => void;
  recommended: boolean;
  siteSettings: React.ReactNode;
};
export function PluginNodeCard({
  group,
  catalog,
  change,
  preview,
  detail,
  configure,
  retry,
  recommended,
  siteSettings,
}: Props) {
  const t = useT();
  const management = useManagedNode(),
    user = useAdminAccount();
  const [expanded, setExpanded] = useState(false),
    panel = useId();
  const nodes = [...catalog.nodes].sort(
    (a, b) =>
      Number(b.node_id === management?.selected) -
        Number(a.node_id === management?.selected) ||
      a.node_id.localeCompare(b.node_id),
  );
  const front = [...group.frontend.values()];
  const plugin = front[0] ?? group.backend!;
  const backend = group.backend,
    global = !!backend && !!catalog.backend_enabled?.includes(backend.id);
  const mutable = user.role === "admin" && !change.busy;
  const summary = front.length
    ? nodes.map((n) => {
        const states = front.map((p) => nodePluginState(n, p.id));
        return {
          node: n.node_id,
          text: [...new Set(states.map((s) => t(s.status)))].join(" / "),
          active: states.some((s) => s.status === "已启用"),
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
        <Button
          className="admin-button"
          aria-label={"查看详情 · " + plugin.title}
          onClick={() => detail(plugin)}
        >
          <Icon name="eye" />
          <UiText text="详情" />
        </Button>
      </div>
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
      {front.length > 0 && (
        <>
          <Button
            className={styles.expand}
            aria-expanded={expanded}
            aria-controls={panel}
            onClick={() => setExpanded(!expanded)}
          >
            <span>
              {summary.length <= 3
                ? summary.map((s) => s.node + " " + s.text).join(" · ")
                : t("{enabled} 个已启用 / {total} 个前端", {
                    enabled: summary.filter((s) => s.active).length,
                    total: summary.length,
                  })}
            </span>
            <Icon name="chevron" />
          </Button>
          {expanded && (
            <div id={panel} className={styles.nodes}>
              {nodes.flatMap((n) =>
                front.map((p) => {
                  const s = nodePluginState(n, p.id),
                    presence = management?.nodes.find(
                      (v) => v.node_id === n.node_id,
                    );
                  const online =
                    presence?.state === "online" && !management?.error;
                  const upgrade = !!n.policy && !!n.inventory?.management;
                  const allowed =
                    !s.pkg?.server_entry ||
                    !!n.inventory?.management?.server_allowed.includes(p.id);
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
                          {s.pkg && !allowed ? " · " + t("需要部署授权") : ""}
                          {!online && n.reported_at
                            ? " · " +
                              t("最近上报") +
                              " " +
                              new Date(n.reported_at).toLocaleString()
                            : ""}
                        </small>
                      </div>
                      <div className={styles.rowActions}>
                        {s.pkg?.management?.fields?.length ||
                        s.pkg?.management?.panel_html ? (
                          <Button
                            className="admin-button"
                            disabled={!mutable || !online || !upgrade}
                            onClick={() => configure(n, s.pkg!)}
                          >
                            <Icon name="settings" />
                            <UiText text="配置" />
                          </Button>
                        ) : null}
                        {s.status === "部分启用" && allowed && s.pkg && (
                          <Button
                            className="admin-button"
                            disabled={!mutable || !online}
                            onClick={() =>
                              s.pkg &&
                              void change.prepare(p.title, true, {
                                node: n,
                                packages: [s.pkg],
                              })
                            }
                          >
                            <UiText text="完成启用" />
                          </Button>
                        )}
                        {(n.delivery_error ||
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
                        <Switch
                          aria-label={p.title + " · " + n.node_id}
                          checked={s.desired || s.service}
                          disabled={
                            !mutable ||
                            !online ||
                            !s.pkg ||
                            !n.enabled ||
                            !upgrade ||
                            (!allowed && !s.desired && !s.service)
                          }
                          onCheckedChange={(v) =>
                            s.pkg &&
                            void change.prepare(p.title, v, {
                              node: n,
                              packages: [s.pkg],
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                }),
              )}
            </div>
          )}
        </>
      )}
      {siteSettings}
    </section>
  );
}

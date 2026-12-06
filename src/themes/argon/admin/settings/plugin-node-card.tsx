"use client";
import { adminDateTime } from "@/core/date-time";
import { useId, useState } from "react";
import type {
  ExtensionCatalog,
  FrontendPluginInfo,
  InstalledPlugin,
  NodeExtensionInventory,
} from "@/core/contracts/settings";
import {
  disabledBackendFor,
  hasDeliverySettings,
  nodePluginFields,
  nodePluginState,
  type ManagedPlugin,
} from "@/core/plugins/node-management";
import { useManagedNode } from "@/core/admin/managed-node";
import type { WorkspacePluginAction } from "@/core/admin/workspace-plugin-actions";
import { useAdminAccount } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import { useAvailablePluginAdminSettings } from "@/core/plugins/admin-settings";
import type { usePluginChange } from "@/core/plugins/use-plugin-change";
import { Button } from "../../components/ui/primitives";
import { ActionPopover } from "../../components/ui/action-popover";
import { Checkbox } from "../../components/ui/checkbox";
import { Switch } from "../../components/ui/switch";
import { UiText, useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { MediaPreview } from "../media/media-preview";
import styles from "./plugins.module.css";
import { PluginDetails } from "./plugin-details";
import { PluginConfiguration } from "./plugin-configuration";
import { presenceLabels } from "./node-status-dots";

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
  expanded: boolean;
  onToggle: () => void;
  onMissingBackend: (id: string, nodeId: string) => void;
  requestRemoteAction?: (request: WorkspacePluginAction) => void;
  preview: string | null;
  plugin: InstalledPlugin;
  node?: NodeExtensionInventory;
  configure: (node: NodeExtensionInventory, plugin: FrontendPluginInfo) => void;
  retry: (node: string) => void;
  recommended: boolean;
  selection?: { checked: boolean; toggle: () => void };
};
export function focusPluginScope(
  groupId: string,
  nodeId?: string,
  pluginId?: string,
) {
  const group = document.querySelector(
    `[data-plugin-scope-group="${CSS.escape(groupId)}"]`,
  );
  const selector = nodeId
    ? `[data-scope-node="${CSS.escape(nodeId)}"]` +
      (pluginId ? `[data-scope-plugin="${CSS.escape(pluginId)}"]` : "")
    : "[data-scope-backend]";
  const row = group?.querySelector<HTMLElement>(selector);
  const target =
    row?.querySelector<HTMLButtonElement>('[role="switch"]:enabled') ?? row;
  target?.focus();
  return !!target;
}

export function PluginNodeCard({
  group,
  catalog,
  change,
  busy,
  expanded,
  onToggle,
  onMissingBackend,
  requestRemoteAction,
  preview,
  plugin,
  node,
  configure,
  retry,
  recommended,
  selection,
}: Props) {
  const t = useT();
  const management = useManagedNode(),
    user = useAdminAccount();
  const [details, setDetails] = useState(false),
    panel = useId();
  const [configurationId, setConfigurationId] = useState<string>();
  const front = [...group.frontend.values()];
  const configurations = useAvailablePluginAdminSettings(
    front.filter((pkg) => !hasDeliverySettings(pkg)),
  );
  const writable = can(user, "settings:write");
  const configuration = writable
    ? configurations.find((pkg) => pkg.id === configurationId)
    : undefined;
  const nodes = front.length
    ? [...catalog.nodes].sort(
        (a, b) =>
          Number(b.node_id === management?.selected) -
            Number(a.node_id === management?.selected) ||
          a.node_id.localeCompare(b.node_id),
      )
    : [];
  const backend = group.backend,
    global = !!backend && !!catalog.backend_enabled?.includes(backend.id);
  const mutable = user.role === "admin" && !busy;
  const nodeScopes = nodes.map((node) => {
    const packages = front.map((pkg) => ({
      pkg,
      state: nodePluginState(node, pkg.id),
    }));
    const presence = management?.nodes.find((v) => v.node_id === node.node_id);
    const online = presence?.state === "online" && !management?.error;
    const presenceLabel = management?.error
      ? "状态未更新"
      : presence
        ? presenceLabels[presence.state]
        : "尚未确认";
    const statuses = packages.map(({ state }) => state.status);
    const enabled = packages.some(({ state }) => state.confirmed);
    let tone = "muted";
    if (node.enabled) {
      if (statuses.some((status) => /失败|不可用|需要部署授权/.test(status)))
        tone = "failed";
      else if (statuses.some((status) => /等待|加载中|部分/.test(status)))
        tone = "waiting";
      else if (enabled) tone = "good";
    }
    const statusLabels = node.enabled
      ? [presenceLabel, ...new Set(statuses)]
      : ["节点已停用"];
    const label = [
      node.node_id,
      ...statusLabels.map((status) => t(status)),
    ].join(" · ");
    return { node, packages, online, presenceLabel, tone, enabled, label };
  });
  const enabledCount = nodeScopes.filter((scope) => scope.enabled).length;
  const scopeDescription = [
    backend && t(global ? "后端已启用" : "后端未启用"),
    front.length > 0 &&
      t("{enabled} 个已启用 / {total} 个前端", {
        enabled: enabledCount,
        total: nodeScopes.length,
      }),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section
      className={styles.row}
      data-plugin-scope-group={group.id}
      data-selected={selection?.checked || undefined}
    >
      <div className={styles.cardHeader}>
        <div className={styles.headerContent}>
          {selection && (
            <label className={styles.selectionMark}>
              <Checkbox
                aria-label={t("选择 {name}", { name: plugin.title })}
                checked={selection.checked}
                disabled={busy}
                onChange={selection.toggle}
              />
            </label>
          )}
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
        </div>
        <div className={styles.cardActions}>
          <div className={styles.wideActions}>
            {writable &&
              configurations.map((pkg) => (
                <Button
                  key={pkg.id}
                  className={styles.detailButton}
                  aria-label={t("站点配置") + " · " + pkg.title}
                  disabled={busy}
                  onClick={() => setConfigurationId(pkg.id)}
                >
                  <Icon name="settings" />
                  <UiText text="站点配置" />
                </Button>
              ))}
            <Button
              className={styles.detailButton}
              aria-label={t("查看详情") + " · " + plugin.title}
              onClick={() => setDetails(true)}
            >
              <UiText text="详情" />
            </Button>
          </div>
          <div className={styles.moreActions}>
            <ActionPopover
              label={t("更多操作") + " · " + plugin.title}
              className="admin-icon-button"
              panelClassName={styles.actionMenu}
              triggerContent={<Icon name="more" />}
            >
              {(close) => (
                <>
                  {writable &&
                    configurations.map((pkg) => (
                      <Button
                        key={pkg.id}
                        className="admin-button"
                        disabled={busy}
                        onClick={() => {
                          close();
                          setConfigurationId(pkg.id);
                        }}
                      >
                        <Icon name="settings" />
                        <UiText text="站点配置" />
                        {configurations.length > 1 && " · " + pkg.title}
                      </Button>
                    ))}
                  <Button
                    className="admin-button"
                    onClick={() => {
                      close();
                      setDetails(true);
                    }}
                  >
                    <Icon name="eye" />
                    <UiText text="详情" />
                  </Button>
                </>
              )}
            </ActionPopover>
          </div>
          <Button
            className={styles.scopeButton}
            aria-expanded={expanded}
            aria-controls={expanded ? panel : undefined}
            aria-label={t("启用范围") + " · " + plugin.title}
            aria-description={scopeDescription}
            onClick={onToggle}
          >
            {backend && (
              <span className={styles.scopeChunk}>
                <Icon name="server" />
                <UiText text="后端" />
                <span className={global ? styles.enabled : styles.disabled}>
                  <UiText text={global ? "开" : "关"} />
                </span>
              </span>
            )}
            {front.length > 0 && (
              <span className={styles.scopeChunk}>
                <UiText text="前端" />
                <span className={styles.scopeDots} aria-hidden="true">
                  {nodeScopes
                    .slice(0, 4)
                    .map(({ node, tone, online, label }) => (
                      <span
                        key={node.node_id}
                        className={styles.dot}
                        data-tone={tone}
                        data-stale={(node.enabled && !online) || undefined}
                        title={label}
                      />
                    ))}
                </span>
                <span className={styles.ratio}>
                  {enabledCount}/{nodeScopes.length}
                </span>
              </span>
            )}
            <Icon name="chevron" className={styles.chevron} />
          </Button>
        </div>
      </div>
      {expanded && (
        <div
          className={`admin-density-controls ${styles.nodes}`}
          id={panel}
          role="group"
          aria-label={t("启用范围") + " · " + plugin.title}
        >
          <div className={styles.panelHeading}>
            <UiText text="启用范围" />
          </div>
          {backend && (
            <div className={styles.nodeRow} data-scope-backend tabIndex={-1}>
              <div className={styles.nodeIdentity}>
                <Icon name="server" />
                <strong>
                  <UiText text="后端全站" />
                </strong>
              </div>
              <div className={styles.rowActions}>
                <span className={styles.nodeStatus}>
                  <UiText text={global ? "已启用" : "未启用"} />
                </span>
                <Switch
                  aria-label={t("后端全站") + " · " + backend.title}
                  checked={global}
                  disabled={!mutable || !catalog.backend_in_sync}
                  onCheckedChange={(enabled) =>
                    void change.prepare(
                      backend.title,
                      enabled,
                      undefined,
                      backend.id,
                    )
                  }
                />
              </div>
            </div>
          )}
          {nodeScopes.flatMap(({ node: n, packages, online, presenceLabel }) =>
            packages.map(({ pkg: p, state: s }) => {
              const upgrade = !!n.policy && !!n.inventory?.management;
              const allowed =
                !s.pkg?.server_entry ||
                !!n.inventory?.management?.server_allowed.includes(p.id);
              const remote =
                management?.pinned && management.selected !== n.node_id;
              const request = (action: WorkspacePluginAction["action"]) => {
                if (!s.pkg) return;
                if (
                  remote &&
                  action === "enable" &&
                  disabledBackendFor(catalog, [s.pkg.id])
                ) {
                  onMissingBackend(s.pkg.id, n.node_id);
                } else if (remote) {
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
                <div
                  className={styles.nodeRow}
                  key={n.node_id + "/" + p.id}
                  data-scope-node={n.node_id}
                  data-scope-plugin={p.id}
                  tabIndex={-1}
                >
                  <div className={styles.nodeIdentity}>
                    <Icon name="desktop" />
                    <div>
                      <strong>
                        <bdi>{n.node_id}</bdi>
                        {front.length > 1 ? " · " + p.title : ""}
                      </strong>
                      <small>
                        {[
                          n.node_id === management?.selected && t("当前节点"),
                          t(presenceLabel),
                          s.pkg &&
                            s.total > 0 &&
                            s.done + "/" + s.total + " worker",
                          s.pkg && "v" + s.pkg.version,
                          s.status === "部分启用" &&
                            t(s.service ? "接收服务运行中" : "界面运行中"),
                          s.pkg &&
                            !allowed &&
                            s.status !== "需要部署授权" &&
                            t("需要部署授权"),
                          !online &&
                            n.reported_at &&
                            t("最近上报") +
                              " " +
                              adminDateTime(n.reported_at, { zone: true }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </div>
                  </div>
                  <div className={styles.rowActions}>
                    <span className={styles.nodeStatus}>
                      {t(n.enabled ? s.status : "节点已停用")}
                    </span>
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
      {configuration && (
        <PluginConfiguration
          key={configuration.id}
          id={configuration.id}
          title={configuration.title}
          onClose={() => setConfigurationId(undefined)}
        />
      )}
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

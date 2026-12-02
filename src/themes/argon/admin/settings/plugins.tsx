"use client";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { useLayoutEffect, useRef, useState } from "react";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { useManagedNode } from "@/core/admin/managed-node";
import { useWorkspacePluginActions } from "@/core/admin/workspace-plugin-actions";
import { useEditorNavigation } from "@/core/content-management/use-editor-navigation";
import {
  rebuildNodeCache,
  type FrontendPluginInfo,
  type NodeExtensionInventory,
} from "@/core/contracts/settings";
import { useExtensionCatalog } from "@/core/plugins/use-catalog";
import {
  hasDeliverySettings,
  pluginGroups,
  type PluginKind,
} from "@/core/plugins/node-management";
import { usePluginChange } from "@/core/plugins/use-plugin-change";
import { themePluginRecommendations } from "@/core/plugins/recommendations";
import { usePluginRuntime } from "@/core/plugins/runtime/context";
import { pluginMatchesSearch } from "@/core/plugins/search";
import { assetUrl } from "@/core/plugins/asset-urls";
import { resourceUrl } from "@/core/content/urls";
import { UiText, useT } from "@/core/i18n/provider";
import { Button, TextField } from "../../components/ui/primitives";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Icon } from "../../components/icon";
import { AdminPageHeading } from "../components/page-heading";
import { AdminLoadingState } from "../components/loading-state";
import { SettingsLayout } from "./section-navigation";
import { SettingsSection } from "./shared";
import { PluginActivationStatus } from "./plugin-activation-status";
import { PluginNodeCard, kinds } from "./plugin-node-card";
import { PluginConfiguration } from "./plugin-configuration";
import { NodePluginSettings, type PluginDraft } from "./node-plugin-settings";
import { usePluginChangeToast } from "./use-plugin-change-toast";
import styles from "./plugins.module.css";

export function PluginsSettingsPage() {
  const { catalog, error, loading, reload } = useExtensionCatalog();
  const t = useT();
  const management = useManagedNode(),
    { baseUrl, csrfToken } = useAdminRequest(),
    user = useAdminAccount();
  const runtimeCatalog = usePluginRuntime().catalog;
  const active = runtimeCatalog?.theme ?? "argon";
  const change = usePluginChange(catalog, reload);
  const applyWithToast = usePluginChangeToast();
  const { request: requestRemoteAction, busy: entryBusy } =
    useWorkspacePluginActions(
      management?.local,
      management?.parentOrigin,
      reload,
    );
  const busy = change.busy || entryBusy;
  const [filter, setFilter] = useState<PluginKind | "all">("all"),
    [search, setSearch] = useState("");
  const [settings, setSettings] = useState<{
    node: NodeExtensionInventory;
    plugin: FrontendPluginInfo;
  }>();
  const [drafts, setDrafts] = useState(() => new Map<string, PluginDraft>());
  useNodeSwitchGuard(drafts.size > 0);
  useEditorNavigation(false, busy);
  const [notice, setNotice] = useState("");
  const restoreAfterChange = useRef(false);
  const groups = catalog ? pluginGroups(catalog) : [];
  const nodes = catalog?.nodes ?? [];
  const node = nodes.find((n) => n.node_id === management?.selected);
  const online =
    management?.nodes.some(
      (n) => n.node_id === node?.node_id && n.state === "online",
    ) && !management?.error;
  const recommended = themePluginRecommendations(
    node?.inventory?.themes ?? [],
    active,
  );
  const suggested =
    node?.inventory?.plugins?.filter(
      (p) =>
        recommended.includes(p.id) && !node.policy?.enabled?.includes(p.id),
    ) ?? [];
  const visible = groups.filter(
    (g) =>
      (filter === "all" || g.kind === filter) &&
      [...g.frontend.values(), ...(g.backend ? [g.backend] : [])].some((p) =>
        pluginMatchesSearch(search, p),
      ),
  );
  const pending = change.pending;
  const returnFocus = change.returnFocus;
  useLayoutEffect(() => {
    if (pending || !restoreAfterChange.current) return;
    restoreAfterChange.current = false;
    // The initiating control may be disabled or removed while the change runs.
    if (document.activeElement === document.body)
      document
        .getElementById("plugins-installed")
        ?.focus({ preventScroll: true });
  }, [pending]);
  const target = pending?.target?.node.node_id ?? t("后端全站");
  const consumers =
    pending && !pending.enabled && !pending.target
      ? nodes
          .filter((n) =>
            pending.backendIds.some((id) => n.policy?.enabled?.includes(id)),
          )
          .map((n) => n.node_id)
      : [];
  const latestNode = settings
    ? nodes.find((n) => n.node_id === settings.node.node_id)
    : undefined;
  const latestPlugin = latestNode?.inventory?.plugins?.find(
    (p) => p.id === settings?.plugin.id,
  );
  const draftKey = settings
    ? JSON.stringify([settings.node.node_id, settings.plugin.id])
    : "";
  function applyChange() {
    if (entryBusy) return false;
    const started = applyWithToast(change, target);
    if (started) setNotice("");
    return started;
  }

  async function retry(nodeId: string) {
    try {
      await rebuildNodeCache(
        baseUrl,
        nodeId,
        { scope: "cache-policy" },
        csrfToken,
      );
      setNotice(t("{node} 已重新排队", { node: nodeId }));
      await reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "重新投递失败");
    }
  }
  return (
    <SettingsLayout fullWidth>
      <AdminPageHeading title="插件管理" />
      <SettingsSection title="已安装插件" id="plugins-installed">
        <div className={styles.tabs} role="group" aria-label="插件类型">
          {(["all", "frontend", "backend", "paired"] as const).map((key) => (
            <Button
              key={key}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              <UiText text={key === "all" ? "全部" : kinds[key]} />
            </Button>
          ))}
        </div>
        <div className={styles.toolbar}>
          <label className="admin-search">
            <Icon name="search" />
            <TextField
              type="search"
              aria-label="搜索插件"
              placeholder="搜索插件"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className={styles.toolbarActions}>
            {node && suggested.length > 0 && (
              <Button
                className="admin-button"
                disabled={
                  !online || !node.policy || user.role !== "admin" || busy
                }
                onClick={() =>
                  void change.prepare("主题推荐插件", true, {
                    node,
                    packages: suggested,
                  })
                }
              >
                <UiText text="启用推荐插件" /> · {node.node_id}
              </Button>
            )}
            <Button
              className="admin-button"
              disabled={busy}
              onClick={() => void reload()}
            >
              <Icon name="refresh" />
              刷新
            </Button>
          </div>
        </div>
        {loading && <AdminLoadingState label="正在读取插件清单…" />}
        {(error || (change.error && !pending)) && (
          <p role="alert">{error || change.error}</p>
        )}
        {notice && <p role="status">{notice}</p>}
        {catalog && !catalog.backend_in_sync && (
          <p role="status">
            <UiText text="后端插件目录有变更，请完成部署登记。" />
          </p>
        )}
        {catalog &&
          visible.map((group) => {
            const localPackage = node?.inventory?.plugins?.find((p) =>
              group.frontend.has(p.id),
            );
            const pkg = localPackage ?? [...group.frontend.values()][0];
            const owner = nodes.find((n) =>
              n.inventory?.plugins?.some(
                (p) => p.id === pkg?.id && p.build === pkg?.build,
              ),
            );
            const frontend =
              (localPackage ? node?.base_url : owner?.base_url) ||
              runtimeCatalog?.assetOrigins?.frontend;
            const backend =
              runtimeCatalog?.assetOrigins?.backend ||
              URL.parse(baseUrl)?.origin;
            const resolvePreview = (
              value: string | undefined,
              side: "frontend" | "backend",
            ) => {
              if (value?.startsWith("@"))
                return assetUrl(
                  value,
                  { id: side === "frontend" && pkg ? pkg.id : group.id, side },
                  { frontend, backend },
                );
              const url = resourceUrl(value);
              const origin = side === "frontend" ? frontend : backend;
              return url?.startsWith("/") && origin
                ? new URL(url, origin).href
                : url;
            };
            const preview =
              resolvePreview(pkg?.preview, "frontend") ??
              resolvePreview(group.backend?.preview, "backend");
            return (
              <PluginNodeCard
                key={group.id}
                group={group}
                catalog={catalog}
                change={change}
                busy={busy}
                requestRemoteAction={requestRemoteAction}
                preview={preview}
                plugin={pkg ?? group.backend!}
                node={node}
                configure={(node, plugin) => setSettings({ node, plugin })}
                retry={(id) => void retry(id)}
                recommended={[...group.frontend.keys()].some((id) =>
                  recommended.includes(id),
                )}
                siteSettings={[...group.frontend.values()]
                  .filter((p) => !hasDeliverySettings(p))
                  .map((p) => (
                    <PluginConfiguration
                      key={p.id}
                      id={p.id}
                      title={p.title}
                      disabled={busy}
                    />
                  ))}
              />
            );
          })}
        {nodes.length > 0 && (
          <details>
            <summary>
              <UiText text="节点部署记录" />
            </summary>
            {nodes.map((n) => (
              <p key={n.node_id}>
                <bdi>{n.node_id}</bdi> ·{" "}
                {n.inventory
                  ? t("{plugins} 个插件、{themes} 个主题", {
                      plugins: n.inventory.plugins?.length ?? 0,
                      themes: n.inventory.themes?.length ?? 0,
                    })
                  : t("尚未登记")}
                {n.reported_at &&
                  " · " + new Date(n.reported_at).toLocaleString()}
                {!n.enabled && " · " + t("节点已停用")}
              </p>
            ))}
          </details>
        )}
        {!loading && !error && !visible.length && (
          <p className={styles.empty}>
            <UiText text="没有匹配的插件。" />
          </p>
        )}
      </SettingsSection>
      {settings && (
        <NodePluginSettings
          key={draftKey}
          {...settings}
          latestNode={latestNode}
          latestPlugin={latestPlugin}
          refresh={reload}
          initial={drafts.get(draftKey)}
          remember={(draft) =>
            setDrafts((previous) => {
              const next = new Map(previous);
              if (draft) next.set(draftKey, draft);
              else next.delete(draftKey);
              return next;
            })
          }
          onSaved={() => {
            setNotice(
              t("{node} 配置已保存，等待节点确认", {
                node: settings.node.node_id,
              }),
            );
            void reload();
          }}
          onClose={() => setSettings(undefined)}
        />
      )}
      {change.activation && (
        <PluginActivationStatus
          activation={change.activation}
          onClose={() => {
            change.closeStatus();
            void reload();
            requestAnimationFrame(() => {
              if (document.activeElement === document.body) {
                const trigger = returnFocus.current;
                (trigger?.isConnected && !trigger.matches(":disabled")
                  ? trigger
                  : document.getElementById("plugins-installed")
                )?.focus({ preventScroll: true });
              }
            });
          }}
        />
      )}
      <ConfirmDialog
        open={!!pending}
        title={t("停用 {name}", {
          name: pending?.title ?? "",
        })}
        description={t("作用范围") + " · " + target}
        busy={change.busy}
        error={change.error}
        confirmDisabled={entryBusy || !!consumers.length || !!change.error}
        returnFocus={returnFocus}
        onCancel={change.clear}
        onConfirm={applyChange}
        onConfirmed={() => {
          restoreAfterChange.current = true;
          change.clear();
        }}
      >
        {!!consumers.length && (
          <p>
            <UiText text="请先停用这些前端上的插件。" />
            {consumers.join("、")}
          </p>
        )}
        {pending?.usage.map((p) => (
          <div key={p.plugin_id}>
            <strong>{p.title}</strong>
            <p>
              已应用页面 {p.applied_pages ?? 0} · 已发布内容{" "}
              {p.published_contents ?? 0} · 定时内容 {p.scheduled_contents ?? 0}{" "}
              · 验证码引用 {p.captcha_references ?? 0} · 运行任务{" "}
              {p.active_tasks ?? 0}
            </p>
          </div>
        ))}
      </ConfirmDialog>
    </SettingsLayout>
  );
}

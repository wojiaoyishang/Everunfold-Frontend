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
import { pluginGroups, type PluginKind } from "@/core/plugins/node-management";
import { usePluginChange } from "@/core/plugins/use-plugin-change";
import { themePluginRecommendations } from "@/core/plugins/recommendations";
import { usePluginRuntime } from "@/core/plugins/runtime/context";
import {
  applyPluginBatch,
  pluginBatchKey,
  type PluginBatch,
  type PluginBatchProgress,
  type PluginBatchResult,
} from "@/core/plugins/plugin-batch";
import { pluginMatchesSearch } from "@/core/plugins/search";
import {
  assetUrl,
  frontendAssetForDisplay,
  pluginAssetPrefix,
} from "@/core/plugins/asset-urls";
import { resourceUrl } from "@/core/content/urls";
import { UiText, useT } from "@/core/i18n/provider";
import { Button, TextField } from "../../components/ui/primitives";
import { Checkbox } from "../../components/ui/checkbox";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Icon } from "../../components/icon";
import { AdminPageHeading } from "../components/page-heading";
import { AdminLoadingState } from "../components/loading-state";
import { SettingsLayout } from "./section-navigation";
import { SettingsSection } from "./shared";
import { focusPluginScope, PluginNodeCard, kinds } from "./plugin-node-card";
import {
  PluginBatchDialog,
  type PluginBatchRequest,
} from "./plugin-batch-dialog";
import { NodePluginSettings, type PluginDraft } from "./node-plugin-settings";
import { usePluginChangeToast } from "./use-plugin-change-toast";
import styles from "./plugins.module.css";

const batchLabels = {
  applied: "已应用",
  pending: "等待同步",
  skipped: "已跳过",
  failed: "失败",
} as const;
const batchProgressLabels = {
  saving: "正在保存插件设置…",
  applying: "正在等待插件应用…",
  refreshing: "正在刷新插件清单…",
} as const;

export function PluginsSettingsPage() {
  const { catalog, error, loading, reload } = useExtensionCatalog();
  const t = useT();
  const management = useManagedNode(),
    { baseUrl, csrfToken } = useAdminRequest(),
    user = useAdminAccount();
  const runtimeCatalog = usePluginRuntime().catalog;
  const localTheme =
    runtimeCatalog?.revision !== "repair" ? runtimeCatalog?.theme : undefined;
  const change = usePluginChange(catalog, reload);
  const applyWithToast = usePluginChangeToast();
  const { request: requestRemoteAction, busy: entryBusy } =
    useWorkspacePluginActions(
      management?.local,
      management?.parentOrigin,
      reload,
    );
  const batchRun = useRef<AbortController | null>(null);
  const [batchProgress, setBatchProgress] = useState<
    Omit<PluginBatchProgress, "phase"> & {
      phase: keyof typeof batchProgressLabels;
    }
  >();
  const [batchRequest, setBatchRequest] = useState<PluginBatchRequest>();
  const [batchResult, setBatchResult] = useState<{
    request: PluginBatchRequest;
    results: PluginBatchResult[];
  }>();
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  useLayoutEffect(() => () => batchRun.current?.abort(), [baseUrl]);
  const busy = change.busy || entryBusy || !!batchProgress;
  const mutable = user.role === "admin" && !user.must_change_password;
  const [filter, setFilter] = useState<PluginKind | "all">("all"),
    [search, setSearch] = useState("");
  const [settings, setSettings] = useState<{
    node: NodeExtensionInventory;
    plugin: FrontendPluginInfo;
  }>();
  const [drafts, setDrafts] = useState(() => new Map<string, PluginDraft>());
  useNodeSwitchGuard(drafts.size > 0, busy);
  useEditorNavigation(false, busy);
  const [notice, setNotice] = useState("");
  const restoreAfterChange = useRef(false);
  const [expanded, setExpanded] = useState<string>();
  const [remoteBlock, setRemoteBlock] = useState<{
    id: string;
    nodeId: string;
  }>();
  const remoteTrigger = useRef<HTMLElement | null>(null);
  const groups = catalog ? pluginGroups(catalog) : [];
  const nodes = catalog?.nodes ?? [];
  const node = nodes.find((n) => n.node_id === management?.selected);
  const online = new Set(
    management?.error
      ? []
      : management?.nodes
          .filter((n) => n.state === "online")
          .map((n) => n.node_id),
  );
  const recommended = themePluginRecommendations(
    node?.inventory?.themes ?? [],
    node?.node_id === management?.local ? (localTheme ?? "") : "",
  );
  const visible = groups.filter(
    (g) =>
      (filter === "all" || g.kind === filter) &&
      [...g.frontend.values(), ...(g.backend ? [g.backend] : [])].some((p) =>
        pluginMatchesSearch(search, p),
      ),
  );
  const pending = change.pending;
  const returnFocus = change.returnFocus;
  const selected = visible.filter(({ id }) => selectedIds.has(id));
  const allSelected = selected.length > 0 && selected.length === visible.length;

  function toggleSelection(id: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function openBatch(action: PluginBatchRequest["action"]) {
    const selectedGroups = action === "recommended" ? [] : selected;
    setBatchRequest({
      action,
      groups: selectedGroups,
      scope:
        node &&
        (action === "recommended" ||
          selectedGroups.some((group) => group.frontend.size > 0))
          ? "current"
          : "backend",
    });
  }
  function applyBatch(batch: PluginBatch, request: PluginBatchRequest) {
    if (!catalog || busy || batchRun.current || !mutable || error) return false;
    const retries = request.retries;
    const report = (results: PluginBatchResult[]) =>
      setBatchResult((previous) => ({
        request,
        results:
          retries && previous
            ? [
                ...previous.results.filter(
                  (item) => !retries.has(pluginBatchKey(item)),
                ),
                ...results,
              ]
            : results,
      }));
    if (!batch.entries.length) {
      report(batch.skipped);
      return true;
    }
    const controller = new AbortController();
    batchRun.current = controller;
    const { signal } = controller;
    setNotice("");
    void applyPluginBatch(
      batch,
      catalog,
      baseUrl,
      csrfToken,
      signal,
      setBatchProgress,
      () => window.dispatchEvent(new Event("everunfold:workspace-updated")),
    )
      .then((results) => {
        if (!signal.aborted) report(results);
      })
      .catch(() => {
        if (!signal.aborted) setNotice(t("操作未完成，请稍后重试。"));
      })
      .finally(async () => {
        if (!signal.aborted) {
          setBatchProgress(
            (previous) => previous && { ...previous, phase: "refreshing" },
          );
          await reload(signal);
        }
        if (batchRun.current === controller) {
          batchRun.current = null;
          setBatchProgress(undefined);
        }
      });
    return true;
  }
  useLayoutEffect(() => {
    if (pending || !restoreAfterChange.current) return;
    restoreAfterChange.current = false;
    // The initiating control may be disabled or removed while the change runs.
    if (document.activeElement === document.body)
      document
        .getElementById("plugins-installed")
        ?.focus({ preventScroll: true });
  }, [pending]);
  const target =
    remoteBlock?.nodeId ?? pending?.target?.node.node_id ?? t("后端全站");
  const dependency = remoteBlock
    ? {
        id: remoteBlock.id,
        title:
          catalog?.backend_plugins?.find((p) => p.id === remoteBlock.id)
            ?.title ?? remoteBlock.id,
        nodes: undefined,
      }
    : change.dependency;
  const consumers = dependency?.nodes;
  function dismiss() {
    setRemoteBlock(undefined);
    change.clear();
  }
  function finishConfirmation() {
    if (!dependency) {
      restoreAfterChange.current = true;
      dismiss();
      return;
    }
    const backendId = dependency.id;
    const nodeId = consumers?.[0];
    // A recommendation can originate outside the current search or type filter.
    const group = nodeId
      ? groups.find((entry) => entry.frontend.has(backendId))
      : groups.find((entry) => entry.backend?.id === backendId);
    if (group) {
      if (!visible.includes(group)) {
        setFilter("all");
        setSearch("");
      }
      setExpanded(group.id);
      requestAnimationFrame(() =>
        focusPluginScope(group.id, nodeId, backendId),
      );
    }
    dismiss();
  }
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
              onClick={() => {
                setFilter(key);
                setSelectedIds(new Set());
              }}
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
              onChange={(e) => {
                setSearch(e.target.value);
                setSelectedIds(new Set());
              }}
            />
          </label>
          <div className={styles.toolbarActions}>
            {node && mutable && (
              <Button
                className="admin-button"
                disabled={busy || !!error}
                onClick={() => openBatch("recommended")}
              >
                <Icon name="plus" />
                <UiText text="启用主题推荐插件" />
              </Button>
            )}
            {catalog && mutable && (
              <Button
                className="admin-button"
                aria-pressed={selecting}
                disabled={busy}
                onClick={() => {
                  setSelecting(!selecting);
                  setSelectedIds(new Set());
                }}
              >
                <Icon name={selecting ? "check" : "checklist"} />
                <UiText text={selecting ? "完成" : "多选"} />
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
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {selecting && mutable && (
          <div className={styles.batchToolbar}>
            <label className={styles.selectAll}>
              <Checkbox
                checked={allSelected}
                ref={(input) => {
                  if (input)
                    input.indeterminate = !allSelected && selected.length > 0;
                }}
                disabled={busy || visible.length === 0}
                onChange={() =>
                  setSelectedIds(
                    new Set(allSelected ? [] : visible.map(({ id }) => id)),
                  )
                }
              />
              <UiText text="选择本页" />
            </label>
            <span role="status" className={styles.recommendationStatus}>
              <UiText
                text="已选 {count} 个插件"
                values={{ count: selected.length }}
              />
            </span>
          </div>
        )}
        {batchProgress && (
          <div className={styles.batchProgress}>
            <div className={styles.batchProgressHeading}>
              <span role="status">
                <UiText text={batchProgressLabels[batchProgress.phase]} />
              </span>
              <span aria-hidden="true">
                {Math.floor(
                  (batchProgress.completed / batchProgress.total) * 100,
                )}
                %
              </span>
            </div>
            <progress
              className={styles.batchProgressTrack}
              aria-label={t("任务进度")}
              max={batchProgress.total}
              value={batchProgress.completed}
            />
          </div>
        )}
        {!batchProgress && batchResult && (
          <div className={styles.batchReport}>
            <details>
              <summary>
                <UiText text="插件操作结果" />
                {" · "}
                {Object.entries(batchLabels)
                  .map(([state, label]) => {
                    const count = batchResult.results.filter(
                      (item) => item.state === state,
                    ).length;
                    return count ? t(label) + " " + count : "";
                  })
                  .filter(Boolean)
                  .join(" · ")}
              </summary>
              <ul>
                {batchResult.results.map((result) => (
                  <li key={pluginBatchKey(result)}>
                    <bdi>{result.title}</bdi>
                    {" · "}
                    <bdi>{result.node?.node_id ?? t("后端全站")}</bdi>
                    {" · "}
                    <UiText text={batchLabels[result.state]} />
                    {result.reason && (
                      <>
                        {" · "}
                        <UiText text={result.reason} />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </details>
            {mutable &&
              batchResult.results.some((item) => item.state === "failed") && (
                <Button
                  className="admin-button"
                  disabled={busy || !!error}
                  onClick={() =>
                    setBatchRequest({
                      ...batchResult.request,
                      retries: new Set(
                        batchResult.results
                          .filter((item) => item.state === "failed")
                          .map(pluginBatchKey),
                      ),
                    })
                  }
                >
                  <UiText text="重试失败项" />
                </Button>
              )}
          </div>
        )}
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
            const previewFile = (value: string) => {
              // The inventory can include a version installed only on a different node.
              // A shared hostname cannot identify that node's files from this document.
              const url = URL.parse(value, location.href);
              if (
                pkg &&
                !localPackage &&
                url?.origin === location.origin &&
                url.pathname.startsWith(pluginAssetPrefix)
              )
                return null;
              return frontendAssetForDisplay(value);
            };
            const resolvePreview = (
              value: string | undefined,
              side: "frontend" | "backend",
            ) => {
              if (value?.startsWith("@"))
                return assetUrl(
                  value,
                  { id: side === "frontend" && pkg ? pkg.id : group.id, side },
                  { frontend, backend },
                  previewFile,
                );
              const url = resourceUrl(value);
              const origin = side === "frontend" ? frontend : backend;
              const href =
                url?.startsWith("/") && origin
                  ? new URL(url, origin).href
                  : url;
              return href && side === "frontend" ? previewFile(href) : href;
            };
            const preview =
              resolvePreview(pkg?.preview, "frontend") ??
              resolvePreview(group.backend?.preview, "backend");
            return (
              <PluginNodeCard
                key={group.id}
                group={group}
                expanded={expanded === group.id}
                onToggle={() =>
                  setExpanded(expanded === group.id ? undefined : group.id)
                }
                onMissingBackend={(id, nodeId) => {
                  remoteTrigger.current =
                    document.activeElement instanceof HTMLElement
                      ? document.activeElement
                      : null;
                  setRemoteBlock({ id, nodeId });
                }}
                catalog={catalog}
                change={change}
                busy={busy}
                requestRemoteAction={requestRemoteAction}
                preview={preview}
                plugin={pkg ?? group.backend!}
                node={node}
                configure={(node, plugin) => setSettings({ node, plugin })}
                retry={(id) => void retry(id)}
                recommended={
                  recommended.includes(group.id) ||
                  [...group.frontend.keys()].some((id) =>
                    recommended.includes(id),
                  )
                }
                selection={
                  selecting && mutable
                    ? {
                        checked: selectedIds.has(group.id),
                        toggle: () => toggleSelection(group.id),
                      }
                    : undefined
                }
              />
            );
          })}
        {selecting && mutable && selected.length > 0 && (
          <div className={styles.batchBar}>
            <span>
              <UiText
                text="已选 {count} 个插件"
                values={{ count: selected.length }}
              />
            </span>
            <div className={styles.toolbarActions}>
              <Button
                className="admin-button admin-button-primary"
                disabled={busy || !!error}
                onClick={() => openBatch("enable")}
              >
                <UiText text="批量启用" />
              </Button>
              <Button
                className="admin-button"
                disabled={busy || !!error}
                onClick={() => openBatch("disable")}
              >
                <UiText text="批量停用" />
              </Button>
            </div>
          </div>
        )}
        {!loading && !error && !visible.length && (
          <p className={styles.empty}>
            <UiText text="没有匹配的插件。" />
          </p>
        )}
      </SettingsSection>
      {catalog && batchRequest && (
        <PluginBatchDialog
          request={batchRequest}
          catalog={catalog}
          currentNode={node}
          localNode={management?.local}
          localTheme={localTheme}
          online={online}
          pinned={!!management?.pinned}
          onClose={() => setBatchRequest(undefined)}
          onApply={applyBatch}
        />
      )}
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
      <ConfirmDialog
        open={!!pending || !!remoteBlock}
        title={
          consumers
            ? t("暂时无法停用 {name}", { name: pending?.title ?? "" })
            : dependency
              ? t("先启用后端服务")
              : t(pending?.enabled ? "启用 {name}" : "停用 {name}", {
                  name: pending?.title ?? "",
                })
        }
        confirmLabel={
          consumers
            ? "查看前端节点"
            : dependency
              ? "查看后端"
              : pending?.enabled
                ? "启用"
                : "停用"
        }
        description={t("作用范围") + " · " + target}
        busy={change.busy}
        confirmDisabled={entryBusy}
        returnFocus={remoteBlock ? remoteTrigger : returnFocus}
        onCancel={dismiss}
        onConfirm={() => !!dependency || applyChange()}
        onConfirmed={finishConfirmation}
      >
        {dependency && (
          <p>
            {consumers
              ? t("请先停用 {nodes} 上的前端插件。", {
                  nodes: consumers.join("、"),
                })
              : t("此节点需要「{name}」的后端服务。", {
                  name: dependency.title,
                })}
          </p>
        )}
      </ConfirmDialog>
    </SettingsLayout>
  );
}

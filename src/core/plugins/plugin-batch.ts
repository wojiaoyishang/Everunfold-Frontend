import {
  readActiveBackendPlugins,
  readExtensions,
  readSettings,
  saveBackendPlugin,
  saveNodePlugin,
  type ExtensionCatalog,
  type FrontendPluginInfo,
  type NodeExtensionInventory,
} from "@/core/contracts/settings";
import { RequestError } from "@/core/http/request";
import { nodePluginApplication, type ManagedPlugin } from "./node-management";
import { themePluginRecommendations } from "./recommendations";

type Target = {
  id: string;
  title: string;
  node?: NodeExtensionInventory;
  plugin?: FrontendPluginInfo;
};
export type PluginBatchResult = Target & {
  state: "applied" | "pending" | "skipped" | "failed";
  reason?: string;
};
export type PluginBatch = {
  enabled: boolean;
  entries: Target[];
  skipped: PluginBatchResult[];
};
export type PluginBatchProgress = {
  phase: "saving" | "applying";
  completed: number;
  total: number;
};

export function pluginBatchKey({ node, id }: Target) {
  return (node?.node_id ?? "") + "/" + id;
}

export function planPluginBatch({
  catalog,
  nodes,
  online,
  backend,
  enabled,
  groups = [],
  themes,
}: {
  catalog: ExtensionCatalog;
  nodes: readonly NodeExtensionInventory[];
  online: ReadonlySet<string>;
  backend: boolean;
  enabled: boolean;
  groups?: readonly ManagedPlugin[];
  themes?: ReadonlyMap<string, string>;
}): PluginBatch {
  const installed = new Map(catalog.backend_plugins?.map((p) => [p.id, p]));
  const availableFrontends = new Set(
    catalog.nodes.flatMap(
      (node) => node.inventory?.plugins?.map((plugin) => plugin.id) ?? [],
    ),
  );
  const active = new Set(catalog.backend_enabled ?? []);
  const entries: Target[] = [],
    skipped: PluginBatchResult[] = [];
  const frontend: Target[] = [];
  const requested = new Set<string>();
  const skip = (item: Target, reason: string) =>
    skipped.push({ ...item, state: "skipped", reason });
  if (!themes && backend)
    for (const group of groups) {
      if (group.backend) requested.add(group.backend.id);
      else
        skip(
          {
            id: group.id,
            title: group.frontend.values().next().value?.title ?? group.id,
          },
          "未安装",
        );
    }
  for (const node of nodes) {
    const theme = themes?.get(node.node_id);
    const installedThemes = node.inventory?.themes ?? [];
    if (themes && !installedThemes.some(({ id }) => id === theme)) {
      skip(
        { id: "", title: node.node_id, node },
        node.enabled && !online.has(node.node_id) ? "离线" : "节点主题尚未确认",
      );
      continue;
    }
    const packages = new Map(node.inventory?.plugins?.map((p) => [p.id, p]));
    const add = (id: string, title: string) =>
      frontend.push({ id, title, node, plugin: packages.get(id) });
    if (theme) {
      for (const id of new Set(
        themePluginRecommendations(installedThemes, theme),
      )) {
        if (backend && installed.has(id)) requested.add(id);
        if (availableFrontends.has(id) || !installed.has(id))
          add(id, packages.get(id)?.title ?? id);
      }
    } else {
      for (const group of groups) {
        if (group.frontend.size)
          for (const [id, p] of group.frontend) add(id, p.title);
        else
          skip(
            { id: group.id, title: group.backend?.title ?? group.id, node },
            "未安装",
          );
      }
    }
  }
  const ordered = new Set<string>();
  function dependencies(id: string, visiting = new Set<string>()) {
    if (ordered.has(id) || visiting.has(id)) return;
    visiting.add(id);
    for (const dependency of installed.get(id)?.requires ?? [])
      if (enabled || requested.has(dependency))
        dependencies(dependency, visiting);
    ordered.add(id);
  }
  for (const id of requested) dependencies(id);
  for (const id of enabled ? ordered : [...ordered].reverse()) {
    const pkg = installed.get(id);
    const item = { id, title: pkg?.title ?? id };
    if (!pkg) skip(item, "未安装");
    else if (!catalog.backend_in_sync || !catalog.site_revision)
      skip(item, "后端插件目录有变更，请完成部署登记。");
    else if (active.has(id) === enabled)
      skip(item, enabled ? "已启用" : "未启用");
    else if (enabled && pkg.requires?.some((dep) => !active.has(dep)))
      skip(item, "后端插件缺少依赖");
    else if (
      !enabled &&
      (catalog.nodes.some((n) => n.policy?.enabled?.includes(id)) ||
        [...active].some((dep) => installed.get(dep)?.requires?.includes(id)))
    )
      skip(item, "请先停用依赖此插件的前端或后端插件。");
    else {
      entries.push(item);
      if (enabled) active.add(id);
      else active.delete(id);
    }
  }
  for (const item of frontend) {
    const { id, plugin } = item;
    const node = item.node!;
    const report = node.inventory?.management;
    const desired = node.policy?.enabled?.includes(id) ?? false;
    const service = node.policy?.services?.includes(id) ?? false;
    if (!plugin) skip(item, "未安装");
    else if (!node.enabled) skip(item, "节点已停用");
    else if (!online.has(node.node_id)) skip(item, "离线");
    else if (
      !node.source_epoch ||
      !node.revision ||
      !node.policy ||
      !plugin.build ||
      report?.source_epoch !== node.source_epoch
    )
      skip(item, "需升级或等待登记");
    else if (
      enabled &&
      plugin.server_entry &&
      !report.server_allowed.includes(id)
    )
      skip(item, "需要部署授权");
    else if (enabled && installed.has(id) && !active.has(id))
      skip(item, "请先启用同名后端插件。");
    else if (
      desired === enabled &&
      service === (enabled && Boolean(plugin.server_entry))
    ) {
      const applied =
        nodePluginApplication(
          node,
          node.source_epoch,
          node.revision,
          [plugin],
          enabled,
        ).status === "applied";
      skip(item, applied ? (enabled ? "已启用" : "未启用") : "等待应用");
    } else entries.push(item);
  }
  return { enabled, entries, skipped };
}

export async function applyPluginBatch(
  batch: PluginBatch,
  catalog: ExtensionCatalog,
  baseUrl: string,
  csrf: string,
  signal: AbortSignal,
  onProgress: (progress: PluginBatchProgress) => void,
  onChange: () => void,
): Promise<PluginBatchResult[]> {
  const results = [...batch.skipped];
  const { enabled } = batch;
  const revisions = new Map<string, number>();
  const stopped = new Set<string>();
  const backend = new Set(catalog.backend_enabled ?? []);
  const backendPackages = catalog.backend_plugins ?? [];
  let siteRevision = catalog.site_revision!;
  let nodes = catalog.nodes;
  let changed = false;
  const awaiting = new Map<
    string,
    { result: PluginBatchResult; revision?: number }
  >();
  // Each entry has a save step and an application check. Rejected writes need
  // no receipt, while unacknowledged writes remain incomplete after the wait.
  const total = batch.entries.length * 2;
  for (const [index, item] of batch.entries.entries()) {
    signal.throwIfAborted();
    onProgress({ phase: "saving", completed: index, total });
    const { id, node, plugin } = item;
    const scope = node?.node_id ?? "";
    const result: PluginBatchResult = { ...item, state: "pending" };
    const fail = (reason: string, state: "failed" | "skipped" = "failed") => {
      result.state = state;
      result.reason = reason;
    };
    results.push(result);
    if (stopped.has(scope)) {
      fail("请核对最新状态后重试。");
      continue;
    }
    if (
      node &&
      enabled &&
      backendPackages.some((p) => p.id === id) &&
      !backend.has(id)
    ) {
      fail("请先启用同名后端插件。", "skipped");
      continue;
    }
    if (!node) {
      if (
        enabled &&
        backendPackages
          .find((p) => p.id === id)
          ?.requires?.some((dep) => !backend.has(dep))
      ) {
        fail("后端插件缺少依赖", "skipped");
        continue;
      }
      if (
        !enabled &&
        (nodes.some((n) => n.policy?.enabled?.includes(id)) ||
          backendPackages.some(
            (p) => backend.has(p.id) && p.requires?.includes(id),
          ))
      ) {
        fail("请先停用依赖此插件的前端或后端插件。", "skipped");
        continue;
      }
    }
    try {
      let revision: number;
      if (node && plugin) {
        const { data } = await saveNodePlugin(
          baseUrl,
          node.node_id,
          id,
          {
            source_epoch: node.source_epoch!,
            expected_revision: revisions.get(scope) ?? node.revision!,
            expected_build: plugin.build!,
            enabled,
          },
          csrf,
          { signal },
        );
        revision = data.revision;
        revisions.set(scope, revision);
      } else {
        const { data } = await saveBackendPlugin(
          baseUrl,
          id,
          {
            expected_revision: siteRevision,
            enabled,
            include_dependencies: false,
          },
          csrf,
          { signal },
        );
        siteRevision = data.site_revision ?? siteRevision;
        nodes = data.nodes;
        if (enabled) backend.add(id);
        else backend.delete(id);
        revision = siteRevision;
      }
      changed = true;
      awaiting.set(pluginBatchKey(item), { result, revision });
    } catch (error) {
      signal.throwIfAborted();
      const status = error instanceof RequestError ? error.status : undefined;
      if (!status || status >= 500) {
        stopped.add(scope);
        changed = true;
        result.reason = "无法确认插件设置是否已保存。请核对最新状态后再试。";
        awaiting.set(pluginBatchKey(item), { result });
      } else {
        if (status === 409 || status === 401 || status === 403)
          stopped.add(scope);
        fail(
          status === 409
            ? "配置或插件版本已更改。请核对最新状态后重试。"
            : ((error instanceof RequestError
                ? error.publicMessage
                : undefined) ?? "操作未完成，请稍后重试。"),
        );
      }
    }
  }
  if (changed) onChange();
  const reportApplication = () =>
    onProgress({ phase: "applying", completed: total - awaiting.size, total });
  if (!awaiting.size) onProgress({ phase: "saving", completed: total, total });
  if (awaiting.size) {
    reportApplication();
    const deadline = performance.now() + 12_000;
    while (awaiting.size && performance.now() < deadline) {
      signal.throwIfAborted();
      const options = {
        signal,
        timeoutMs: Math.min(2_500, deadline - performance.now()),
      };
      const hasBackend = [...awaiting.values()].some(
        ({ result }) => !result.node,
      );
      const [latest, running, delivery] = await Promise.allSettled([
        readExtensions(baseUrl, options),
        hasBackend ? readActiveBackendPlugins(baseUrl, options) : undefined,
        hasBackend ? readSettings(baseUrl, options) : undefined,
      ]);
      signal.throwIfAborted();
      if (latest.status === "fulfilled") {
        const current = latest.value.data;
        const pending = awaiting.size;
        for (const [key, { result, revision }] of awaiting) {
          const { node, id, plugin } = result;
          let applied = false;
          if (node && plugin) {
            const target = current.nodes.find(
              (n) => n.node_id === node.node_id,
            );
            applied =
              nodePluginApplication(
                target,
                node.source_epoch!,
                revision ?? (node.revision ?? 0) + 1,
                [plugin],
                enabled,
              ).status === "applied";
          } else {
            const desired = current.backend_enabled?.includes(id) ?? false;
            const published = running.status === "fulfilled" && running.value;
            const settings =
              delivery.status === "fulfilled" && delivery.value?.data;
            const epoch = catalog.nodes.find(
              (node) => node.source_epoch,
            )?.source_epoch;
            const synchronized =
              settings &&
              (!epoch || settings.source_epoch === epoch) &&
              settings.revision >=
                (revision ?? (catalog.site_revision ?? 0) + 1) &&
              settings.delivery
                .filter((node) => node.enabled)
                .every(
                  (node) =>
                    node.status === "applied" &&
                    node.applied_revision === settings.revision,
                );
            applied = Boolean(
              synchronized &&
              desired === enabled &&
              published &&
              published.data.includes(id) === enabled,
            );
          }
          if (applied) {
            result.state = "applied";
            result.reason = undefined;
            awaiting.delete(key);
          }
        }
        if (awaiting.size !== pending) reportApplication();
      }
      if (!awaiting.size) break;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(
          done,
          Math.min(1500, deadline - performance.now()),
        );
        function done() {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        }
        signal.addEventListener("abort", done, { once: true });
      });
    }
  }
  return results;
}

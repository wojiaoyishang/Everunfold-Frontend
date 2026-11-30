import type {
  BackendPluginInfo,
  ExtensionCatalog,
  FrontendPluginInfo,
  NodeExtensionInventory,
  NodePluginForm,
} from "@/core/contracts/settings";

export function hasDeliverySettings(plugin: FrontendPluginInfo) {
  // Older inventories may omit workspace pages for the bundled delivery plugins.
  return (
    plugin.id === "core.cdn" ||
    plugin.id === "core.media-mirror" ||
    !!plugin.workspace?.pages?.some(
      (page) =>
        page.id === "settings" &&
        page.group === "core.delivery" &&
        page.menu !== false,
    )
  );
}

export function nodePluginFields(
  form?: NodePluginForm | null,
  enabled: readonly string[] = [],
) {
  return (form?.fields ?? []).filter(
    (field) =>
      !field.requires_plugin || enabled.includes(field.requires_plugin),
  );
}
export type PluginKind = "frontend" | "backend" | "paired";
export interface ManagedPlugin {
  id: string;
  frontend: Map<string, FrontendPluginInfo>;
  backend?: BackendPluginInfo;
  kind: PluginKind;
}
export function pluginGroups(catalog: ExtensionCatalog): ManagedPlugin[] {
  const groups = new Map<string, ManagedPlugin>();
  for (const backend of catalog.backend_plugins ?? [])
    groups.set(backend.id, {
      id: backend.id,
      kind: "backend",
      backend,
      frontend: new Map(),
    });
  for (const node of catalog.nodes)
    for (const plugin of node.inventory?.plugins ?? []) {
      const id = plugin.management?.companion ?? plugin.id;
      const group = groups.get(id) ?? {
        id,
        kind: "frontend",
        frontend: new Map<string, FrontendPluginInfo>(),
      };
      group.frontend.set(plugin.id, plugin);
      if (group.backend || plugin.management?.companion) group.kind = "paired";
      groups.set(id, group);
    }
  return [...groups.values()].sort((a, b) => a.id.localeCompare(b.id));
}
export function nodePluginState(node: NodeExtensionInventory, id: string) {
  const pkg = node.inventory?.plugins?.find((p) => p.id === id);
  const report = node.inventory?.management;
  const desired = node.policy?.enabled?.includes(id) ?? false;
  const service = node.policy?.services?.includes(id) ?? false;
  const total = report?.expected_workers ?? 0;
  const workers =
    report?.source_epoch === node.source_epoch ? (report?.workers ?? []) : [];
  const done = workers
    .filter(
      (w) =>
        !w.error &&
        w.revision === node.revision &&
        w.enabled.includes(id) === desired &&
        w.services.includes(id) ===
          (service &&
            desired &&
            (report?.server_allowed.includes(id) ?? false)) &&
        (!(desired || service) || w.builds?.[id] === pkg?.build),
    )
    .reduce((sum, w) => sum + w.count, 0);
  const error = workers.find((w) => w.error)?.error;
  const errors = {
    deployment_required: "需要部署授权",
    package_unavailable: "插件包不可用",
    reload_failed: "重载失败",
    policy_unavailable: "等待策略恢复",
  };
  let status: string;
  if (!node.inventory) status = "尚未上报";
  else if (!pkg) status = "未安装";
  else if (!report || !node.policy) status = "需升级或等待登记";
  else if (node.delivery_error) status = "投递失败";
  else if (error) status = errors[error];
  else if (desired && pkg.server_entry && !report.server_allowed.includes(id))
    status = "需要部署授权";
  else if (!done) status = "等待应用";
  else if (done < total) status = "逐个加载中";
  else if (pkg.server_entry && desired !== service) status = "部分启用";
  else status = desired ? "已启用" : "未启用";
  return { pkg, desired, service, total, done, status };
}

export type PluginWorkerProgress = Readonly<{ ready: number; total: number }>;

export function nodePluginApplication(
  node: NodeExtensionInventory | undefined,
  sourceEpoch: string,
  savedRevision: number,
  packages: readonly FrontendPluginInfo[],
  enabled: boolean,
): {
  status: "applied" | "pending" | "blocked";
  workers?: PluginWorkerProgress;
} {
  if (!node?.enabled || node.source_epoch !== sourceEpoch)
    return { status: "blocked" };
  if (node.revision === undefined || node.revision < savedRevision)
    return { status: "pending" };
  const { inventory, policy } = node;
  const report = inventory?.management;
  if (!policy || !report || report.source_epoch !== sourceEpoch)
    return { status: "pending" };

  const installed = new Map(inventory.plugins?.map((pkg) => [pkg.id, pkg]));
  const requested = packages.map(({ id, build, server_entry }) => ({
    id,
    build,
    hasServerEntry: !!server_entry,
    service: enabled && !!server_entry,
  }));
  if (
    !requested.length ||
    requested.some(({ id, build, hasServerEntry, service }) => {
      const pkg = installed.get(id);
      return (
        !pkg ||
        pkg.build !== build ||
        !!pkg.server_entry !== hasServerEntry ||
        (policy.enabled?.includes(id) ?? false) !== enabled ||
        (policy.services?.includes(id) ?? false) !== service ||
        (service && !report.server_allowed.includes(id))
      );
    })
  )
    return { status: "blocked" };

  const total = report.expected_workers;
  if (!Number.isSafeInteger(total) || total < 1) return { status: "pending" };
  let reported = 0;
  let ready = 0;
  // Worker groups are disjoint: count a group only when its workers applied the entire batch.
  for (const worker of report.workers ?? []) {
    if (!Number.isSafeInteger(worker.count) || worker.count < 1)
      return { status: "pending" };
    reported += worker.count;
    if (reported > total) return { status: "pending" };
    if (
      !worker.error &&
      worker.revision === node.revision &&
      requested.every(
        ({ id, build, service }) =>
          worker.enabled.includes(id) === enabled &&
          worker.services.includes(id) === service &&
          (!enabled || worker.builds?.[id] === build),
      )
    )
      ready += worker.count;
  }
  return {
    status: ready === total ? "applied" : "pending",
    workers: { ready, total },
  };
}

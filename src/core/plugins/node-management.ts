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

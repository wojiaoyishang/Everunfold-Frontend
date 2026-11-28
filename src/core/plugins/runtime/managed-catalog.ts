import type { NodeWorkspace } from "@/core/contracts/settings";
import type { PublicPluginPackage, RuntimeCatalog } from "./types";

/** A target declares what ran. Only this host supplies executable modules. */
export function managedCatalog(
  local: RuntimeCatalog,
  bundled: readonly PublicPluginPackage[],
  target: NodeWorkspace,
): RuntimeCatalog {
  const candidates = [...local.plugins, ...bundled];
  const plugins: PublicPluginPackage[] = [];
  const remotePages: NonNullable<RuntimeCatalog["remotePages"]>[number][] = [];
  const options: Record<string, Record<string, string | boolean>> = {};
  for (const item of target.plugins) {
    const pkg = candidates.find(
      (p) =>
        p.surface === "admin" && p.id === item.id && p.build === item.build,
    );
    if (pkg) plugins.push(pkg);
    else if (item.workspace) remotePages.push(item);
    if (pkg || item.workspace) options[item.id] = item.options ?? {};
  }
  return {
    ...local,
    workspaceStatus: target.status,
    plugins,
    options,
    remotePages,
    disabled: [],
    errors: [],
    revision: JSON.stringify([
      target.node_id,
      target.source_epoch,
      target.revision,
      target.status,
      plugins.map((p) => p.build),
      remotePages,
      options,
    ]),
  };
}

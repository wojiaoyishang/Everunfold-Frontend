import path from "node:path";
import type { FrontendConfiguration } from "@/core/config/schema";
import { pluginEnabled } from "@/core/settings/plugin-activation";
import type { CachePolicy, PublicSettings } from "@/core/contracts/settings";
import { effectivePluginOptions } from "@/core/plugins/runtime/catalog-scope";
import { FileSettingsStore } from "../settings/store";
import { runtimeLog } from "../runtime-log";
import { readInstalledPlugins } from "./packages";
import { loadPluginHttpRoutes } from "./routes";
import { publishNodePolicy, type PluginWorkerReport } from "./worker-state";
import type { ReplicaWrite } from "../settings/receiver";

export async function nodePluginRuntime(
  root: string,
  config: FrontendConfiguration,
  write?: ReplicaWrite,
) {
  const epoch = config.settings.sourceEpoch;
  const node = config.frontendNodeId;
  const store = epoch
    ? new FileSettingsStore(
        path.resolve(root, config.settings.directory),
        node,
        epoch,
      )
    : null;
  let routes: Awaited<ReturnType<typeof loadPluginHttpRoutes>>;
  let report: PluginWorkerReport = { revision: 0, enabled: [], services: [] };
  let signature = "",
    sent = "",
    nextScan = 0,
    lastRevision = -1,
    stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  function announce(error?: PluginWorkerReport["error"]) {
    const state = { ...report, error: error ?? null };
    const message = JSON.stringify(state);
    if (message === sent) return;
    sent = message;
    if (error)
      runtimeLog("warn", "plugin_reload", "节点插件配置尚未生效", {
        node_id: node,
        reason: error,
      });
    if (process.connected)
      process.send?.({ kind: "plugin-worker", node, epoch, state }, () => {});
  }
  async function apply() {
    const item = await store?.read("cache-policy");
    const policy = (item?.value as CachePolicy | undefined)?.plugins;
    const revision = item?.revision ?? 0;
    if (!item && store && (await store.hasClearedRevision("cache-policy"))) {
      routes = undefined;
      signature = "";
      report = { revision: 0, enabled: [], services: [] };
      if (epoch)
        publishNodePolicy({
          node,
          epoch,
          revision: 0,
          policy: { enabled: [], services: [] },
        });
      announce("policy_unavailable");
      return;
    }
    if (lastRevision === revision && Date.now() < nextScan) return;
    lastRevision = revision;
    nextScan = Date.now() + 10000;
    const { packages, errors } = await readInstalledPlugins(
      path.resolve(root, config.plugins.directory),
      path.join(root, "var/cache/plugin-packages"),
    );
    const site = (await store?.read("public-settings"))?.value as
      PublicSettings | undefined;
    const options = policy
      ? effectivePluginOptions(packages, policy, site?.cdn)
      : undefined;
    let enabled: string[] = [];
    let services: readonly string[] = [];
    if (policy) {
      enabled = policy.enabled ?? [];
      services = policy.services ?? [];
    } else if (item && site) {
      enabled = packages
        .filter(({ manifest }) => pluginEnabled(site.extensions, manifest.id))
        .map(({ manifest }) => manifest.id);
      services = config.plugins.serverEnabled;
    } else if (!store) {
      services = config.plugins.serverEnabled;
    }
    const wanted = new Set([...enabled, ...services]);
    for (const id of wanted) {
      const pkg = packages.find((p) => p.manifest.id === id);
      if (!pkg || errors.some((e) => e.directory === pkg.manifest.directory)) {
        announce("package_unavailable");
        return;
      }
    }
    if (services.some((id) => !config.plugins.serverEnabled.includes(id))) {
      announce("deployment_required");
      return;
    }
    const builds = packages
      .filter((p) => services.includes(p.manifest.id))
      .map((p) => [p.manifest.id, p.manifest.build, options?.[p.manifest.id]]);
    const next = JSON.stringify(builds);
    const candidate =
      signature === next
        ? routes
        : await loadPluginHttpRoutes(root, config, write, services, options);
    routes = candidate;
    signature = next;
    report = {
      revision,
      enabled: [...enabled].sort(),
      services: [...services].sort(),
      builds: Object.fromEntries(
        packages
          .filter((p) => wanted.has(p.manifest.id))
          .map((p) => [p.manifest.id, p.manifest.build]),
      ),
    };
    if (policy && epoch)
      publishNodePolicy({
        node,
        epoch,
        revision,
        policy: { ...policy, options },
      });
    announce();
  }
  async function cycle() {
    try {
      await apply();
    } catch {
      announce("reload_failed");
    }
    if (!stopped) {
      timer = setTimeout(() => void cycle(), 1500);
      timer.unref();
    }
  }
  await cycle();
  return {
    internal: (...args: Parameters<NonNullable<typeof routes>["internal"]>) =>
      routes?.internal(...args),
    web: (...args: Parameters<NonNullable<typeof routes>["web"]>) =>
      routes?.web(...args) ?? Promise.resolve(false),
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

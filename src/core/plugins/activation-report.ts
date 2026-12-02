import {
  readActivePluginContributions,
  readExtensions,
  readRuntime,
  readSettings,
  type ActivePluginContributions,
  type RuntimeOverview,
  type SettingsState,
} from "@/core/contracts/settings";
import { pluginEnabled } from "@/core/settings/plugin-activation";
import { nodePluginApplication } from "./node-management";
import type { PluginActivation } from "./use-plugin-change";

type Delivery = Pick<
  SettingsState,
  "revision" | "source_epoch" | "delivery"
> & {
  value: Pick<SettingsState["value"], "extensions">;
};

export function backendActivationReport(
  ids: readonly string[],
  revision: number,
  epoch: string | undefined,
  settings?: Delivery,
  active?: ActivePluginContributions,
  runtime?: Pick<
    RuntimeOverview,
    "telemetry_available" | "instances" | "plans"
  >,
) {
  let sync: "pending" | "applied" | "blocked" | "failed" | undefined;
  let nodes: { applied: number; total: number; failed: string[] } | undefined;
  if (settings) {
    if (epoch && epoch !== settings.source_epoch) sync = "blocked";
    else if (settings.revision < revision) sync = "pending";
    else if (!ids.every((id) => pluginEnabled(settings.value.extensions, id)))
      sync = "blocked";
    else {
      const enabled = settings.delivery.filter((node) => node.enabled);
      const applied = enabled.filter(
        (node) =>
          node.status === "applied" &&
          node.desired_revision === settings.revision &&
          node.applied_revision === node.desired_revision,
      );
      const failed = enabled.filter((node) => node.status === "failed");
      nodes = {
        applied: applied.length,
        total: enabled.length,
        failed: failed.map((node) => node.node_id),
      };
      if (failed.length) sync = "failed";
      else sync = applied.length === enabled.length ? "applied" : "pending";
    }
  }

  const apiReady =
    active && ids.every((id) => Object.hasOwn(active.backend ?? {}, id));
  const online = (role: string) =>
    runtime?.telemetry_available
      ? runtime.instances.filter(
          (instance) => instance.role === role && instance.state === "online",
        ).length
      : undefined;
  const workerOnline = online("worker");
  const schedulerOnline = online("scheduler");
  const plans =
    runtime?.plans.filter(
      (plan) => ids.includes(plan.plugin) && plan.available,
    ) ?? [];
  const usesWorker = plans.some((plan) => plan.kind === "periodic");
  const usesScheduler = plans.length > 0;
  return {
    scope: "backend" as const,
    apiReady,
    sync,
    nodes,
    workerOnline,
    schedulerOnline,
    usesScheduler,
    finished:
      sync === "blocked" ||
      (apiReady &&
        sync === "applied" &&
        workerOnline !== undefined &&
        (!usesWorker || workerOnline > 0) &&
        (!usesScheduler || (schedulerOnline ?? 0) > 0)),
  };
}

export async function readPluginActivationReport(
  activation: PluginActivation,
  revision: number,
  signal: AbortSignal,
) {
  const { baseUrl, target, backendIds } = activation;
  const options = { signal, timeoutMs: 8000 };
  if (target) {
    const { data } = await readExtensions(baseUrl, options);
    const node = data.nodes.find(
      (entry) => entry.node_id === target.node.node_id,
    );
    const application = nodePluginApplication(
      node,
      target.node.source_epoch!,
      revision,
      target.packages,
      true,
    );
    const management = node?.inventory?.management;
    const problem =
      application.status === "pending" &&
      (node?.delivery_error
        ? "投递失败"
        : management?.source_epoch === target.node.source_epoch &&
            management?.workers?.some(
              (worker) => worker.revision === node?.revision && worker.error,
            )
          ? "工作进程报告加载异常"
          : undefined);
    return {
      scope: "frontend" as const,
      application,
      problem,
      finished: application.status !== "pending",
    };
  }
  const [settings, active, runtime] = await Promise.allSettled([
    readSettings(baseUrl, options),
    readActivePluginContributions(baseUrl, options),
    readRuntime(baseUrl, options),
  ]);
  return backendActivationReport(
    backendIds,
    revision,
    activation.backendEpoch,
    settings.status === "fulfilled" ? settings.value.data : undefined,
    active.status === "fulfilled" ? active.value.data : undefined,
    runtime.status === "fulfilled" ? runtime.value.data : undefined,
  );
}

export type PluginActivationReport = Awaited<
  ReturnType<typeof readPluginActivationReport>
>;

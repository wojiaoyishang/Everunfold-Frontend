import {
  readActivePluginContributions,
  readRuntime,
  readSettings,
  type ActivePluginContributions,
  type RuntimeOverview,
  type SettingsState,
} from "@/core/contracts/settings";
import { pluginEnabled } from "@/core/settings/plugin-activation";
export type BackendActivation = {
  ids: string[];
  revision: number;
  epoch?: string;
};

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

export async function readBackendActivationReport(
  baseUrl: string,
  { ids, revision, epoch }: BackendActivation,
  signal: AbortSignal,
) {
  const options = { signal, timeoutMs: 3000 };
  const [settings, active, runtime] = await Promise.allSettled([
    readSettings(baseUrl, options),
    readActivePluginContributions(baseUrl, options),
    readRuntime(baseUrl, options),
  ]);
  return backendActivationReport(
    ids,
    revision,
    epoch,
    settings.status === "fulfilled" ? settings.value.data : undefined,
    active.status === "fulfilled" ? active.value.data : undefined,
    runtime.status === "fulfilled" ? runtime.value.data : undefined,
  );
}

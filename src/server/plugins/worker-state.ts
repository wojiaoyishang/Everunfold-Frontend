import process from "node:process";
import type {
  NodePluginPolicy,
  WorkerPluginState,
} from "@/core/contracts/settings";

/** Next's server bundle and the HTTP listener run in the same worker. */
const key = Symbol.for("everunfold.node-plugin-policy");
type Active = {
  node: string;
  epoch: string;
  revision: number;
  policy: NodePluginPolicy;
};
const host = process as NodeJS.Process & { [key]?: Active };
export function activeNodePolicy(node: string, epoch?: string) {
  const active = host[key];
  return active?.node === node && active.epoch === epoch ? active : undefined;
}
export function publishNodePolicy(value: Active) {
  host[key] = value;
}
export type PluginWorkerReport = Omit<WorkerPluginState, "count">;

import type { WorkerPluginState } from "../../src/core/contracts/settings";
import type { PluginWorkerReport } from "../../src/server/plugins/worker-state";

export function pluginWorkerReports(expected: number) {
  const ready = new Set<number>();
  const reports = new Map<
    number,
    { node: string; epoch: string; state: PluginWorkerReport }
  >();
  return {
    message(pid: number, value: unknown) {
      if (!value || typeof value !== "object" || !("kind" in value)) return;
      if (value.kind === "plugin-listening") ready.add(pid);
      if (
        value.kind === "plugin-worker" &&
        "node" in value &&
        "epoch" in value &&
        "state" in value
      )
        reports.set(
          pid,
          value as { node: string; epoch: string; state: PluginWorkerReport },
        );
    },
    remove(pid: number) {
      ready.delete(pid);
      reports.delete(pid);
    },
    snapshot(node: string, epoch: string) {
      const groups = new Map<string, WorkerPluginState>();
      for (const [pid, report] of reports) {
        if (!ready.has(pid) || report.node !== node || report.epoch !== epoch)
          continue;
        const key = JSON.stringify(report.state);
        const previous = groups.get(key);
        if (previous) previous.count++;
        else groups.set(key, { ...report.state, count: 1 });
      }
      return { expected_workers: expected, workers: [...groups.values()] };
    },
  };
}

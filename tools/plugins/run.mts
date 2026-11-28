import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { pluginWorkerReports } from "./worker-reports";
import { watchInventory } from "./inventory.mts";
import { configurationEnvironment } from "../../src/core/config/deployment";
import { readConfigurationFiles } from "../../src/core/config/files";
import { frontendWorkerCount, superviseFrontend } from "../frontend-cluster";
import { frontendMetricsEnabled } from "../frontend-metrics";
import { ClusterRegistry } from "@prometheus-io/client";
const root = fileURLToPath(new URL("../../", import.meta.url));
const project = process.env.EVERUNFOLD_PROJECT_ROOT ?? root;
const dev = process.argv[2] === "dev";
if (!dev) process.env.NODE_ENV = "production";
const output = dev ? path.join(root, "var/cache/plugins") : undefined;
const env = dev
  ? process.env
  : configurationEnvironment(readConfigurationFiles(project).settings);
if (env.EVERUNFOLD_LOG_FORMAT !== undefined)
  process.env.EVERUNFOLD_LOG_FORMAT = env.EVERUNFOLD_LOG_FORMAT;
const count = dev ? 1 : frontendWorkerCount(env.FRONTEND_WORKERS);
let stopCompile = () => {};
if (dev) {
  const [{ exportThemes }, { watchPlugins }] = await Promise.all([
    import("./theme-catalog.mts"),
    import("./watch.mjs"),
  ]);
  await exportThemes(root);
  stopCompile = await watchPlugins(root, output);
}
const reports = pluginWorkerReports(count);
const stopInventory = watchInventory(root, output, reports.snapshot, project);
const server = path.join(root, "tools/server.mts");
const args = [...(dev ? ["--dev"] : []), ...process.argv.slice(3)];
if (count > 1) {
  // The only periodic recovery loop lives next to the inventory watcher.
  const { configuredReplicaRecovery } =
    await import("../../src/server/settings/runtime");
  const recovery = configuredReplicaRecovery(project);
  const registry = frontendMetricsEnabled(env)
    ? new ClusterRegistry()
    : undefined;
  superviseFrontend(
    root,
    server,
    args,
    count,
    recovery,
    (code) => {
      recovery.stop();
      stopInventory();
      process.exitCode = code;
    },
    registry ? () => registry.clusterMetrics() : undefined,
    reports,
  );
} else {
  const next = spawn(process.execPath, ["--import", "tsx", server, ...args], {
    cwd: root,
    stdio: ["inherit", "inherit", "inherit", "ipc"],
    env: { ...process.env, ...(output ? { PLUGINS_DIRECTORY: output } : {}) },
  });
  if (next.pid) {
    const pid = next.pid;
    next.on("message", (message) => reports.message(pid, message));
    next.once("exit", () => reports.remove(pid));
  }
  let ending = false;
  function stop(signal: NodeJS.Signals = "SIGTERM") {
    if (ending) return;
    ending = true;
    stopCompile();
    stopInventory();
    next.kill(signal);
  }
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => stop(signal));
  next.on("error", () => {
    stop();
    process.exitCode = 1;
  });
  next.on("exit", (code, signal) => {
    stopCompile();
    stopInventory();
    process.exitCode = code ?? (ending && signal ? 0 : 1);
  });
}

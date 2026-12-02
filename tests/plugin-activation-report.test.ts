import assert from "node:assert/strict";
import test from "node:test";
import type {
  DeliveryState,
  RuntimeInstance,
  RuntimePlan,
} from "../src/core/contracts/settings";
import { backendActivationReport } from "../src/core/plugins/activation-report";

const plugin = "example.jobs";
const active = {
  frontend_routes: {},
  backend: { [plugin]: { routes: 0, shortcodes: 0 } },
};
const delivery = (overrides: Partial<DeliveryState> = {}): DeliveryState => ({
  node_id: "web",
  enabled: true,
  desired_revision: 9,
  applied_revision: 9,
  status: "applied",
  applied_at: null,
  error: null,
  ...overrides,
});
const settings = {
  revision: 9,
  source_epoch: "source",
  value: { extensions: { enabled_plugins: [plugin] } },
  delivery: [
    delivery(),
    delivery({ node_id: "old", enabled: false, status: "not_configured" }),
  ],
};
const instance = (role: string, state: string): RuntimeInstance => ({
  id: role + state,
  role,
  state,
  host: "host",
  pid: 1,
  started_at: 1,
  heartbeat: 2,
});
const plan = (kind: string): RuntimePlan => ({
  id: plugin + ".task",
  plugin,
  kind,
  title: "Task",
  available: true,
  enabled: true,
  interval: 6,
  manual: true,
  next_at: null,
});
const runtime = {
  telemetry_available: true,
  instances: [
    instance("worker", "online"),
    instance("worker", "stopped"),
    instance("worker", "stale"),
    instance("scheduler", "online"),
  ],
  plans: [plan("periodic")],
};

test("backend activation separately confirms the site revision, node receipts, current API, and worker heartbeats", () => {
  const report = backendActivationReport(
    [plugin],
    8,
    "source",
    settings,
    active,
    runtime,
  );
  assert.equal(report.apiReady, true);
  assert.equal(report.workerOnline, 1);
  assert.equal(report.schedulerOnline, 1);
  assert.deepEqual(report.nodes, { applied: 1, total: 1, failed: [] });
  assert.ok(report.finished);
  assert.equal(
    backendActivationReport(
      [plugin],
      9,
      "source",
      settings,
      { frontend_routes: {}, backend: {} },
      runtime,
    ).apiReady,
    false,
  );
  assert.equal(
    backendActivationReport([plugin], 9, "source", settings, undefined, runtime)
      .apiReady,
    undefined,
  );
  assert.equal(
    backendActivationReport([plugin], 9, "source", settings, active, {
      ...runtime,
      telemetry_available: false,
    }).workerOnline,
    undefined,
  );
});

test("older settings or receipts never acknowledge a save, and replaced policies are reported", () => {
  const report = (value: typeof settings) =>
    backendActivationReport([plugin], 9, "source", value, active, runtime);
  assert.equal(report({ ...settings, revision: 8 }).sync, "pending");
  assert.equal(
    report({ ...settings, source_epoch: "replacement" }).sync,
    "blocked",
  );
  assert.equal(
    report({ ...settings, value: { extensions: { enabled_plugins: [] } } })
      .sync,
    "blocked",
  );
  assert.equal(
    report({
      ...settings,
      delivery: [delivery({ desired_revision: 8, applied_revision: 8 })],
    }).nodes?.applied,
    0,
  );
  assert.equal(
    report({ ...settings, delivery: [delivery({ applied_revision: 8 })] }).nodes
      ?.applied,
    0,
  );
  const failed = report({
    ...settings,
    delivery: [
      delivery({ status: "failed", applied_revision: 8, error: "unreachable" }),
    ],
  });
  assert.deepEqual(failed.nodes?.failed, ["web"]);
  assert.equal(failed.finished, false);
  const noNodes = report({ ...settings, delivery: [] });
  assert.deepEqual(noNodes.nodes, { applied: 0, total: 0, failed: [] });
  assert.ok(noNodes.finished);
});

test("task workers and schedulers are distinct, and a resident task does not run in a Celery worker", () => {
  const onlyScheduler = {
    ...runtime,
    instances: [instance("scheduler", "online")],
  };
  const report = (data: typeof runtime) =>
    backendActivationReport([plugin], 9, "source", settings, active, data);
  assert.equal(report(onlyScheduler).workerOnline, 0);
  assert.equal(report(onlyScheduler).finished, false);
  assert.ok(report({ ...onlyScheduler, plans: [plan("resident")] }).finished);
  assert.equal(
    report({ ...runtime, instances: [instance("worker", "online")] }).finished,
    false,
  );
  const unrelated = report({
    ...runtime,
    instances: [],
    plans: [{ ...plan("periodic"), plugin: "other" }],
  });
  assert.equal(unrelated.usesScheduler, false);
  assert.ok(unrelated.finished);
});

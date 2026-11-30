import assert from "node:assert/strict";
import test from "node:test";
import type {
  FrontendPluginInfo,
  NodeExtensionInventory,
} from "../src/core/contracts/settings";
import {
  hasDeliverySettings,
  nodePluginApplication,
  nodePluginState,
  pluginGroups,
} from "../src/core/plugins/node-management";
import { publicPluginOptions } from "../src/core/plugins/runtime/catalog-scope";
import { pluginWorkerReports } from "../tools/plugins/worker-reports";

const receiver: FrontendPluginInfo = {
  id: "test.receiver",
  title: "Receiver",
  build: "b".repeat(64),
  server_entry: true,
  management: {
    companion: "test.sender",
    fields: [
      { key: "caption", label: "Caption", public: true },
      { key: "private_note", label: "Operator note" },
    ],
  },
};
const standalone = {
  id: "test.gallery",
  title: "Gallery",
  build: "a".repeat(64),
};
const epoch = "00000000-0000-4000-8000-000000000001";
test("delivery settings use the sidebar for named packages and registered settings pages", () => {
  for (const id of ["core.cdn", "core.media-mirror"])
    assert.ok(hasDeliverySettings({ ...standalone, id }));
  const page = {
    id: "settings",
    label: "Delivery",
    group: "core.delivery",
    permission: "settings:read",
  };
  const withPage = (overrides: Partial<typeof page> & { menu?: boolean }) =>
    hasDeliverySettings({
      ...standalone,
      workspace: { pages: [{ ...page, ...overrides }] },
    });
  assert.ok(withPage({}));
  assert.ok(!withPage({ menu: false }));
  assert.ok(!withPage({ id: "history" }));
  assert.ok(!hasDeliverySettings(receiver));
});

function node(
  id: string,
  plugins: FrontendPluginInfo[],
): NodeExtensionInventory {
  return {
    node_id: id,
    enabled: true,
    reported_at: null,
    revision: 3,
    source_epoch: epoch,
    policy: { enabled: [receiver.id], services: [receiver.id] },
    inventory: {
      pages: { pages: [] },
      plugins,
      management: {
        source_epoch: epoch,
        server_allowed: [receiver.id],
        expected_workers: 2,
        workers: [],
      },
    },
  };
}

test("matrix groups complementary packages once even when only the remote node installed a receiver", () => {
  const a = node("a", [standalone]),
    b = node("b", [receiver]);
  const rows = pluginGroups({
    nodes: [a, b],
    backend_plugins: [
      {
        id: "test.sender",
        title: "Sender",
        version: "1.2.0",
        build: "c".repeat(64),
      },
      {
        id: "test.back",
        title: "Only backend",
        version: "1.0.0",
        build: "d".repeat(64),
      },
    ],
  });
  assert.deepEqual(
    rows.map((r) => [r.id, r.kind]),
    [
      ["test.back", "backend"],
      ["test.gallery", "frontend"],
      ["test.sender", "paired"],
    ],
  );
  const unpaired = pluginGroups({ nodes: [a, b], backend_plugins: [] }).find(
    (group) => group.id === "test.sender",
  );
  assert.equal(unpaired?.kind, "paired");
  assert.equal(unpaired?.backend, undefined);
  assert.equal(unpaired?.frontend.get(receiver.id)?.id, receiver.id);
  assert.equal(nodePluginState(a, receiver.id).status, "未安装");
  assert.equal(nodePluginState(b, receiver.id).status, "等待应用");
});

test("only listening workers with the current node, epoch, revision, build and routes acknowledge a change", () => {
  const b = node("b", [receiver]),
    reports = pluginWorkerReports(2);
  const state = {
    revision: 3,
    enabled: [receiver.id],
    services: [receiver.id],
    builds: { [receiver.id]: receiver.build },
  };
  const message = { kind: "plugin-worker", node: "b", epoch, state };
  function refresh() {
    Object.assign(b.inventory!.management!, reports.snapshot("b", epoch));
    return nodePluginState(b, receiver.id);
  }
  reports.message(10, message);
  reports.message(11, { ...message, epoch: "previous" });
  assert.equal(refresh().done, 0);
  for (const pid of [10, 11])
    reports.message(pid, { kind: "plugin-listening" });
  assert.equal(refresh().done, 1);
  reports.message(11, {
    ...message,
    state: { ...state, builds: { [receiver.id]: "obsolete" } },
  });
  assert.equal(refresh().done, 1);
  reports.message(11, message);
  assert.equal(refresh().status, "已启用");
  reports.message(10, {
    ...message,
    state: { ...state, error: "reload_failed" },
  });
  assert.equal(refresh().status, "重载失败");
  reports.remove(10);
  assert.equal(refresh().done, 1);
  b.source_epoch = "fresh";
  assert.equal(refresh().done, 0);
});

test("batch application requires every requested package on every current worker", () => {
  const current = node("b", [receiver, standalone]);
  const report = current.inventory!.management!;
  const packages = [receiver, standalone];
  current.policy!.enabled!.push(standalone.id);
  const worker = {
    count: 1,
    revision: 3,
    enabled: [receiver.id, standalone.id],
    services: [receiver.id],
    builds: {
      [receiver.id]: receiver.build,
      [standalone.id]: standalone.build,
    },
  };
  const state = () => nodePluginApplication(current, epoch, 3, packages, true);
  report.workers = [worker];
  assert.equal(state(), "pending");
  report.workers.push({ ...worker, revision: 2 });
  assert.equal(state(), "pending");
  report.workers[1] = {
    ...worker,
    builds: { ...worker.builds, [standalone.id]: "c".repeat(64) },
  };
  assert.equal(state(), "pending");
  report.workers[1] = { ...worker, services: [] };
  assert.equal(state(), "pending");
  report.workers = [{ ...worker, count: 2 }];
  assert.equal(state(), "applied");
  current.revision = 4;
  assert.equal(state(), "pending");
  report.workers = [{ ...worker, revision: 4, count: 2 }];
  assert.equal(state(), "applied");

  current.policy!.enabled = [receiver.id];
  assert.equal(state(), "blocked");
  assert.equal(
    nodePluginApplication(current, "repaired-epoch", 3, packages, true),
    "blocked",
  );
});

test("application distinguishes unavailable server authorization from worker lag", () => {
  const current = node("b", [receiver]);
  const report = current.inventory!.management!;
  report.server_allowed = [];
  assert.equal(
    nodePluginApplication(current, epoch, 3, [receiver], true),
    "blocked",
  );
  current.policy = { enabled: [], services: [] };
  const state = () =>
    nodePluginApplication(current, epoch, 3, [receiver], false);
  report.workers = [
    { revision: 2, count: 2, enabled: [receiver.id], services: [receiver.id] },
  ];
  assert.equal(state(), "pending");
  report.workers = [
    {
      revision: 3,
      count: 2,
      enabled: [],
      services: [],
      error: "reload_failed",
    },
  ];
  assert.equal(state(), "pending");
  report.workers[0].error = null;
  assert.equal(state(), "applied");
});

test("catalog exposes only active packages' explicitly public options", () => {
  const packages = [
    {
      manifest: {
        id: receiver.id,
        management: receiver.management ?? undefined,
      },
    },
  ];
  const options: Record<string, Record<string, string | boolean>> = {
    [receiver.id]: {
      caption: "Visible",
      private_note: "hidden",
      other: "undeclared",
    },
    [standalone.id]: { x: true },
  };
  assert.deepEqual(publicPluginOptions(packages, [], options), {
    [receiver.id]: { caption: "Visible" },
  });
  assert.deepEqual(publicPluginOptions(packages, [receiver.id], options), {});
});

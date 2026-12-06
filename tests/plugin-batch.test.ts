import assert from "node:assert/strict";
import test from "node:test";
import type {
  ExtensionCatalog,
  FrontendPluginInfo,
  InstalledTheme,
  NodeExtensionInventory,
} from "../src/core/contracts/settings";
import {
  applyPluginBatch,
  planPluginBatch,
  pluginBatchKey,
  type PluginBatchProgress,
} from "../src/core/plugins/plugin-batch";
import { pluginGroups } from "../src/core/plugins/node-management";

const source_epoch = "6525f7ff-b61e-47e4-b735-8e6fdba63444";
const paired = { id: "test.paired", title: "Paired", build: "a".repeat(64) };
const special = { id: "test.special", title: "Special", build: "b".repeat(64) };
const base = {
  id: "test.base",
  title: "Base",
  build: "c".repeat(64),
  version: "1.0.0",
};
const theme: InstalledTheme = {
  id: "argon",
  title: "Argon",
  recommended_plugins: [paired.id],
};
function node(
  node_id: string,
  plugins: FrontendPluginInfo[],
  enabled: string[] = [],
): NodeExtensionInventory {
  return {
    node_id,
    source_epoch,
    enabled: true,
    revision: 2,
    reported_at: null,
    policy: { enabled, services: [], options: {} },
    inventory: {
      pages: { pages: [] },
      plugins,
      themes: [
        theme,
        { id: "paper", title: "Paper", parent: "argon" },
        { id: "mono", title: "Mono", recommended_plugins: [special.id] },
      ],
      management: { source_epoch, server_allowed: [], expected_workers: 1 },
    },
  };
}
function deployment(
  nodes: NodeExtensionInventory[],
  backend_enabled: string[] = [],
): ExtensionCatalog {
  return {
    nodes,
    site_revision: 10,
    backend_in_sync: true,
    backend_enabled,
    backend_plugins: [
      base,
      { ...paired, version: "1.0.0", requires: [base.id] },
    ],
  };
}

test("recommendations resolve each applied theme and require an explicit backend scope", () => {
  const nodes = [
    node("first", [paired]),
    node("second", [special]),
    node("third", [special]),
  ];
  const catalog = deployment(nodes);
  const input = {
    catalog,
    nodes,
    online: new Set(["first", "second", "third"]),
    enabled: true,
    themes: new Map([
      ["first", "paper"],
      ["second", "mono"],
    ]),
  };
  const frontend = planPluginBatch({ ...input, backend: false });
  assert.deepEqual(frontend.entries.map(pluginBatchKey), [
    "second/test.special",
  ]);
  assert.deepEqual(
    frontend.skipped.map((item) => [pluginBatchKey(item), item.reason]),
    [
      ["third/", "节点主题尚未确认"],
      ["first/test.paired", "请先启用同名后端插件。"],
    ],
  );
  const all = planPluginBatch({ ...input, backend: true });
  assert.deepEqual(all.entries.map(pluginBatchKey), [
    "/test.base",
    "/test.paired",
    "first/test.paired",
    "second/test.special",
  ]);
});

test("bulk shutdown respects frontend consumers and removes backend dependents first", () => {
  const nodes = [node("first", [paired], [paired.id])];
  const catalog = deployment(nodes, [base.id, paired.id]);
  const input = {
    catalog,
    nodes: [],
    online: new Set<string>(),
    groups: pluginGroups(catalog),
    enabled: false,
    backend: true,
  };
  const blocked = planPluginBatch(input);
  assert.equal(blocked.entries.length, 0);
  assert.deepEqual(blocked.skipped.map(pluginBatchKey), [
    "/test.paired",
    "/test.base",
  ]);
  const ready = deployment([node("first", [paired])], [base.id, paired.id]);
  const allowed = planPluginBatch({
    ...input,
    catalog: ready,
    groups: pluginGroups(ready),
  });
  assert.deepEqual(allowed.entries.map(pluginBatchKey), [
    "/test.paired",
    "/test.base",
  ]);
});

test("bulk frontend scope skips already desired, offline and unauthorized targets", () => {
  const needsServer = { ...special, server_entry: true };
  const nodes = [
    node("first", [paired, needsServer], [paired.id]),
    node("second", [paired, needsServer]),
  ];
  const catalog = deployment(nodes, [paired.id, base.id]);
  const batch = planPluginBatch({
    catalog,
    nodes,
    online: new Set(["first"]),
    groups: pluginGroups(catalog).filter((group) => group.frontend.size),
    enabled: true,
    backend: false,
  });
  assert.equal(batch.entries.length, 0);
  assert.deepEqual(
    batch.skipped.map(({ reason }) => reason),
    ["等待应用", "需要部署授权", "离线", "离线"],
  );
});

test("bulk writes advance each node's revision independently and report partial failures", async ({
  mock,
}) => {
  const first = node("first", [paired, special]);
  const second = node("second", [paired, special]);
  const catalog = deployment([first, second], [paired.id, base.id]);
  const batch = planPluginBatch({
    catalog,
    nodes: catalog.nodes,
    online: new Set(["first", "second"]),
    groups: pluginGroups(catalog).filter((group) => group.frontend.size),
    enabled: true,
    backend: false,
  });
  const state = structuredClone(catalog);
  const calls: string[] = [];
  const updates: PluginBatchProgress[] = [];
  const reply = (data: unknown) =>
    Response.json({ success: true, code: 200, data });
  mock.method(globalThis, "fetch", async (url: URL, request: RequestInit) => {
    if (request.method === "GET") return reply(state);
    const parts = url.pathname.split("/");
    const id = parts.at(-1)!;
    const target = state.nodes.find((entry) => entry.node_id === parts[4])!;
    const revision = target.revision!;
    const enabled = target.policy!.enabled!;
    assert.equal(request.method, "PATCH");
    assert.deepEqual(JSON.parse(String(request.body)), {
      source_epoch,
      expected_revision: revision,
      expected_build: target.inventory!.plugins!.find(
        (plugin) => plugin.id === id,
      )!.build,
      enabled: true,
    });
    calls.push(target.node_id + "/" + id);
    if (target.node_id === "first" && id === special.id)
      return Response.json({ success: false, code: 409 }, { status: 409 });
    enabled.push(id);
    target.revision = revision + 1;
    target.inventory!.management!.workers = [
      {
        count: 1,
        revision: target.revision,
        enabled,
        services: [],
        builds: Object.fromEntries(
          target.inventory!.plugins!.map((p) => [p.id, p.build!]),
        ),
      },
    ];
    return reply({
      node_id: target.node_id,
      source_epoch,
      revision: target.revision,
      value: { plugins: target.policy },
      delivery: {
        node_id: target.node_id,
        enabled: true,
        desired_revision: target.revision,
        applied_revision: target.revision,
        status: "applied",
        applied_at: null,
        error: null,
      },
    });
  });
  const results = await applyPluginBatch(
    batch,
    catalog,
    "https://fixture.invalid",
    "mock",
    AbortSignal.timeout(2000),
    (progress) => updates.push(progress),
    () => {},
  );
  assert.deepEqual(calls, [
    "first/test.paired",
    "first/test.special",
    "second/test.paired",
    "second/test.special",
  ]);
  assert.deepEqual(
    results.map(({ state }) => state),
    ["applied", "failed", "applied", "applied"],
  );
  assert.deepEqual(updates, [
    { phase: "saving", completed: 0, total: 8 },
    { phase: "saving", completed: 1, total: 8 },
    { phase: "saving", completed: 2, total: 8 },
    { phase: "saving", completed: 3, total: 8 },
    { phase: "applying", completed: 5, total: 8 },
    { phase: "applying", completed: 8, total: 8 },
  ]);
});

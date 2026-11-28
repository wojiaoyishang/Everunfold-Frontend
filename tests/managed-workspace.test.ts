import assert from "node:assert/strict";
import test from "node:test";
import { managedCatalog } from "../src/core/plugins/runtime/managed-catalog";
import {
  effectivePluginOptions,
  publicPluginOptions,
} from "../src/core/plugins/runtime/catalog-scope";
import type {
  PublicPluginPackage,
  RuntimeCatalog,
} from "../src/core/plugins/runtime/types";
import type {
  NodeWorkspace,
  NodePluginForm,
} from "../src/core/contracts/settings";
import { createAdminPluginRegistry } from "../src/core/admin/navigation";

function adminPackage(id: string, build: string): PublicPluginPackage {
  return {
    id,
    build,
    surface: "admin",
    directory: "feature",
    protocol: "plugin-package-2",
    sdk: 2,
    title: id,
    description: "",
    development: false,
    entries: { shared: "shared.mjs" },
    assets: {},
    components: [],
    pages: [],
    shortcodes: [],
  };
}
test("remote workspaces load only the target's acknowledged versions and field values", () => {
  const a = adminPackage("sample.a", "a".repeat(64)),
    b = adminPackage("sample.b", "b".repeat(64));
  const local: RuntimeCatalog = {
    protocol: "plugin-catalog-2",
    theme: "argon",
    revision: "local",
    development: false,
    disabled: [b.id],
    plugins: [a],
    errors: [],
    options: { [a.id]: { caption: "local" } },
  };
  const target: NodeWorkspace = {
    node_id: "B",
    revision: 3,
    source_epoch: "epoch",
    status: "ready",
    reported_at: null,
    plugins: [{ id: b.id, build: b.build, options: { caption: "remote" } }],
  };
  const ready = managedCatalog(local, [b], target);
  assert.deepEqual(ready.plugins, [b]);
  assert.deepEqual(ready.disabled, []);
  assert.deepEqual(ready.options, { [b.id]: { caption: "remote" } });
  const otherBuild = {
    id: b.id,
    build: "c".repeat(64),
    workspace: {
      pages: [
        { id: "settings", label: "Settings", permission: "settings:read" },
      ],
    },
  };
  const fallback = managedCatalog(local, [b], {
    ...target,
    plugins: [otherBuild],
  });
  assert.deepEqual(fallback.plugins, []);
  assert.deepEqual(fallback.remotePages, [otherBuild]);
  assert.notEqual(ready.revision, fallback.revision);
  assert.notEqual(
    ready.revision,
    managedCatalog(local, [b], { ...target, status: "pending" }).revision,
  );
});
test("inherited defaults and conditional node options preserve explicit false and empty overrides", () => {
  const management: NodePluginForm = {
    fields: [
      {
        key: "prefix",
        label: "Prefix",
        kind: "url",
        inherit_from: "cdn.images",
        public: true,
      },
      {
        key: "show",
        label: "Show",
        kind: "switch",
        requires_plugin: "sample.dep",
        public: true,
      },
      { key: "private", label: "Private" },
    ],
  };
  const packages = [{ manifest: { id: "sample.a", management } }];
  const defaults = { images: "https://static.example" };
  const values = { show: false, private: "server-only", unused: "old" };
  const policy = {
    enabled: ["sample.a"],
    services: [],
    options: { "sample.a": values },
  };
  const inherited = effectivePluginOptions(packages, policy, defaults);
  assert.deepEqual(inherited, {
    "sample.a": { prefix: defaults.images, private: "server-only" },
  });
  assert.deepEqual(publicPluginOptions(packages, [], inherited), {
    "sample.a": { prefix: defaults.images },
  });
  const overrides = effectivePluginOptions(
    packages,
    {
      ...policy,
      enabled: ["sample.a", "sample.dep"],
      options: { "sample.a": { ...values, prefix: "" } },
    },
    defaults,
  );
  assert.deepEqual(publicPluginOptions(packages, [], overrides), {
    "sample.a": { prefix: "", show: false },
  });
  assert.equal(policy.options["sample.a"].unused, "old");
});
test("a remote plugin menu which refers to an unknown host group stays reachable in Settings", () => {
  const navigation = createAdminPluginRegistry(
    [
      {
        pluginId: "sample.unknown",
        id: "prefs",
        label: "Preferences",
        permission: "settings:read",
        component: "",
        menu: { group: "core.later" },
      },
    ],
    [],
  );
  assert.equal(
    navigation.resolve("/admin/plugins/sample.unknown/prefs")?.menu?.group,
    "core.settings",
  );
});

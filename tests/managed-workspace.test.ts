import assert from "node:assert/strict";
import test from "node:test";
import {
  effectivePluginOptions,
  publicPluginOptions,
} from "../src/core/plugins/runtime/catalog-scope";
import type { NodePluginForm } from "../src/core/contracts/settings";
import { createAdminPluginRegistry } from "../src/core/admin/navigation";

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

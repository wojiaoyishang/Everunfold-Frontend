import assert from "node:assert/strict";
import test from "node:test";
import { generalSettings } from "../src/core/admin/general-settings/catalog";
import {
  saveSources,
  type ReadSource,
} from "../src/core/admin/general-settings/save-sources";
import {
  builtinSettingsTemplates,
  pluginTemplates,
} from "../src/core/admin/general-settings/templates";
import { createAdminPluginRegistry } from "../src/core/admin/navigation";
import { isManagementRoute, loginReturnPath } from "../src/core/auth/routes";
import { createPluginRegistry } from "../src/core/plugins/create-registry";
import type { GeneralMenu } from "../src/core/contracts/settings";
import cdn from "../src/plugins/cdn/plugin";
import receiver from "../src/plugins/media-mirror-receiver/plugin";
import ai from "../src/plugins/ai-writing/plugin";
import injection from "../src/plugins/page-injections/plugin";

test("built-in and installed plugin settings resolve by menu metadata", () => {
  const registry = createPluginRegistry([cdn, ai, injection, receiver]);
  const templates = [
    ...builtinSettingsTemplates,
    ...pluginTemplates(registry.adminPages),
  ];
  const directory = generalSettings(templates, receiver.id);
  const menus = directory.menus();
  assert.equal(builtinSettingsTemplates.length, 15);
  assert.equal(menus.length, 18);
  for (const m of menus) {
    assert.equal(m.type, "general-settings");
    assert.ok(m.icon && m.permission);
    const p = directory.page(m.meta);
    assert.ok(p?.sections.list().length);
    assert.ok(p.components.get(`host.${m.meta.page_id}.body`));
  }
  const mirror = menus.find(
    (m) => m.meta.page_id === "core.settings.media-mirror",
  )!;
  const page = directory.page(mirror.meta)!;
  assert.equal(page.components.get("core.media-mirror.receiver"), undefined);
  for (const contribute of registry.settingsContributions)
    contribute(directory);
  assert.equal(
    page.components.get("core.media-mirror.receiver")?.kind,
    "panel",
  );
  page.components.update("core.media-mirror.receiver", {
    order: 2,
    label: "接收端",
  });
  assert.equal(
    page.components.get("core.media-mirror.receiver")?.label,
    "接收端",
  );
  assert.throws(() =>
    page.sections.add({ id: "somebody.else", label: "非法" }),
  );
  assert.equal(directory.operations().length, 2);
  assert.equal(
    templates.find((p) => p.menu === mirror),
    undefined,
  );
  assert.equal(
    generalSettings(templates, receiver.id)
      .page(mirror.meta)
      ?.components.get("core.media-mirror.receiver"),
    undefined,
  );
});

test("backend menus are confined to a typed settings route and a host icon", () => {
  const id = "backend.example.search.settings";
  const menu: GeneralMenu = {
    type: "general-settings",
    meta: { page_id: id },
    label: "曲库",
    permission: "settings:read",
    icon: "unknown-icon",
  };
  const registry = createAdminPluginRegistry(
    [],
    [],
    [menu, { ...menu, meta: { page_id: "unrelated.section" } }],
  );
  const route = `/admin/settings/general/${id}`;
  assert.equal(registry.resolve(route)?.meta?.page_id, id);
  assert.equal(registry.resolve(route)?.icon, "extension");
  assert.ok(
    registry.navigation
      .find((g) => g.id === "core.settings")
      ?.items.some((p) => p.href === route),
  );
  assert.equal(loginReturnPath(route), route);
  assert.equal(isManagementRoute(route + "/other"), false);
  assert.equal(
    isManagementRoute("/admin/settings/general/unrelated.section"),
    false,
  );
});

test("one page save respects invalid drafts, independent receipts and unmounted sources", async () => {
  let first = true,
    second = true,
    invalid = true,
    rejected = true;
  const calls: string[] = [];
  const sources = new Map<string, ReadSource>();
  sources.set("first", () => ({
    dirty: first,
    busy: false,
    save: () => {
      calls.push("first");
      first = false;
      sources.delete("removed");
    },
    reset: () => {
      first = false;
    },
  }));
  sources.set("second", () => ({
    dirty: second,
    busy: false,
    invalid,
    save: async () => {
      calls.push("second");
      if (rejected) return false;
      second = false;
      return true;
    },
    reset: () => {
      second = false;
    },
  }));
  sources.set("removed", () => ({
    dirty: true,
    busy: false,
    reset: () => {},
    save: () => {
      throw new Error("unmounted");
    },
  }));
  assert.equal(await saveSources(sources), false);
  assert.deepEqual(calls, []);
  invalid = false;
  assert.equal(await saveSources(sources), false);
  assert.deepEqual(calls, ["first", "second"]);
  rejected = false;
  assert.equal(await saveSources(sources), true);
  assert.deepEqual(calls, ["first", "second", "second"]);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  createAdminPluginRegistry,
  workspaceNavigation,
} from "../src/core/admin/navigation";
import { adminMenuEntries } from "../src/core/admin/registry";
import { adminRoutePermission, can } from "../src/core/accounts/permissions";
import { isManagementRoute, loginReturnPath } from "../src/core/auth/routes";
import { pluginAdminRoute } from "../src/core/plugins/admin-routes";
import { createPluginRegistry } from "../src/core/plugins/create-registry";
import type { FrontendPlugin } from "../src/core/plugins/types";
import type { AuthUser } from "../src/core/contracts/auth";
import aiWriting from "../src/plugins/ai-writing/plugin";
import injections from "../src/plugins/page-injections/plugin";
import cdn from "../src/plugins/cdn/plugin";
import receiver from "../src/plugins/media-mirror-receiver/plugin";

const definition = {
  id: "settings",
  label: "Plugin settings",
  component: "fixture.admin.panel",
  permission: "settings:write",
};

const fixture = (setup: FrontendPlugin["setup"]): FrontendPlugin => ({
  id: "fixture.admin",
  version: "1.0.0",
  surface: "admin",
  setup,
});

test("plugin administration uses the private workspace on direct navigation", () => {
  const path = "/admin/plugins/fixture.admin/settings";
  assert.deepEqual(pluginAdminRoute(path), {
    pluginId: "fixture.admin",
    pageId: "settings",
  });
  assert.ok(isManagementRoute(path));
  assert.equal(loginReturnPath(path), path);
  for (const invalid of [
    "/admin/plugins/fixture.admin",
    "/admin/plugins/fixture.admin/settings/unknown",
    "/admin/plugins/fixture.admin/%73ettings",
  ]) {
    assert.equal(pluginAdminRoute(invalid), undefined);
    assert.equal(isManagementRoute(invalid), false);
    assert.equal(loginReturnPath(invalid), "/");
  }
});

test("registered plugin pages extend built-in groups or create their own sections and branches", () => {
  const registry = createPluginRegistry([
    fixture(({ adminPages, components }) => {
      components.register(definition.component);
      adminPages.registerGroup({ id: "tools", label: "Extra tools" });
      adminPages.registerGroup({
        id: "advanced",
        label: "Advanced",
        parent: "core.tools",
      });
      adminPages.register({
        ...definition,
        menu: { group: "core.settings", order: 25 },
      });
      adminPages.register({
        ...definition,
        id: "drafts",
        menu: { group: "tools" },
      });
      adminPages.register({
        ...definition,
        id: "advanced-page",
        menu: { group: "advanced" },
      });
      adminPages.register({ ...definition, id: "hidden", menu: false });
    }),
  ]);
  const navigation = createAdminPluginRegistry(
    registry.adminPages,
    registry.adminMenuGroups,
  );
  const route = "/admin/plugins/fixture.admin/";
  const settings = navigation.navigation.find(
    (group) => group.id === "core.settings",
  );
  assert.ok(settings?.items.some((page) => page.href === route + "settings"));
  const own = navigation.navigation.find(
    (group) => group.label === "Extra tools",
  );
  assert.deepEqual(
    own?.items.map((page) => page.href),
    [route + "drafts"],
  );
  const advanced = navigation.navigation.find(
    (group) => group.id === "core.tools",
  );
  assert.ok(advanced);
  assert.ok(
    adminMenuEntries(advanced, () => true).some(
      (entry) =>
        entry.kind === "branch" &&
        entry.items[0]?.href === route + "advanced-page",
    ),
  );
  assert.ok(
    !adminMenuEntries(advanced, (item) => !item.href.startsWith(route)).some(
      (entry) => entry.kind === "branch",
    ),
  );
  assert.equal(navigation.resolve(route + "hidden")?.menu, null);
  assert.deepEqual(
    createAdminPluginRegistry([], [])
      .navigation.flatMap((group) => group.items)
      .filter((page) => page.href.startsWith(route)),
    [],
  );
});

test("optional pages share the Plugins section immediately above Settings", () => {
  const thirdParty = fixture(({ adminPages, components }) => {
    components.register(definition.component);
    adminPages.register(definition);
    adminPages.registerGroup({
      id: "advanced",
      label: "Advanced",
      parent: "core.plugins",
    });
    adminPages.register({
      ...definition,
      id: "advanced-page",
      menu: { group: "advanced" },
    });
    adminPages.register({
      ...definition,
      id: "reports",
      menu: { group: "core.plugins" },
    });
  });
  const { adminPages, adminMenuGroups } = createPluginRegistry([
    aiWriting,
    injections,
    thirdParty,
  ]);
  const registry = createAdminPluginRegistry(adminPages, adminMenuGroups);
  const groups = registry.navigation;
  const settingsIndex = groups.findIndex(
    (group) => group.id === "core.settings",
  );
  const plugins = groups[settingsIndex - 1];
  assert.equal(plugins?.id, "core.plugins");
  assert.deepEqual(plugins.items.map((item) => item.href).sort(), [
    "/admin/plugins/core.ai-writing/settings",
    "/admin/plugins/core.page-injections/settings",
    "/admin/plugins/fixture.admin/advanced-page",
    "/admin/plugins/fixture.admin/reports",
    "/admin/plugins/fixture.admin/settings",
  ]);
  assert.equal(
    registry.resolve("/admin/settings/plugins")?.menu?.group,
    "core.settings",
  );
  const reader: AuthUser = {
    id: "member",
    username: "member",
    display_name: "Member",
    role: "user",
    permissions: { "settings:read": "all" },
  };
  assert.ok(
    !workspaceNavigation(registry, adminPages, reader, "/admin").groups.some(
      (group) => group.id === "core.plugins",
    ),
  );
  assert.ok(
    !createAdminPluginRegistry([], []).navigation.some(
      (group) => group.id === "core.plugins",
    ),
  );
});

test("content delivery has one sidebar entry with tabs for the enabled, authorized pages", () => {
  const mirror = "/admin/settings/media-mirror";
  const cdnPage = "/admin/plugins/core.cdn/settings";
  const extra = "/admin/plugins/fixture.admin/settings";
  const thirdParty = fixture(({ adminPages, components }) => {
    components.register(definition.component);
    adminPages.register({
      ...definition,
      menu: { group: "core.delivery", order: 80 },
    });
  });
  const admin: AuthUser = {
    id: "admin",
    username: "admin",
    display_name: "Admin",
    role: "admin",
  };
  const limited = (permission: string): AuthUser => ({
    ...admin,
    role: "user",
    permissions: { [permission]: "all" },
  });
  function visible(plugins: FrontendPlugin[], pathname: string, user = admin) {
    const { adminPages, adminMenuGroups } = createPluginRegistry(plugins);
    const registry = createAdminPluginRegistry(adminPages, adminMenuGroups);
    const { groups, tabs } = workspaceNavigation(
      registry,
      adminPages,
      user,
      pathname,
    );
    const entries = groups
      .flatMap((group) => group.entries)
      .filter(
        (entry) => entry.kind !== "page" && entry.branch.id === "core.delivery",
      );
    assert.ok(entries.length <= 1);
    const entry = entries[0];
    if (!entry) return { links: [], active: false };
    assert.equal(entry.kind, "tabs");
    return {
      links: entry.kind === "tabs" ? entry.items.map((item) => item.href) : [],
      active: entry === tabs,
    };
  }
  assert.deepEqual(visible([receiver], mirror), {
    links: [mirror],
    active: true,
  });
  assert.deepEqual(visible([], cdnPage), { links: [mirror], active: false });
  for (const pathname of [cdnPage, mirror, extra])
    assert.deepEqual(visible([cdn, receiver, thirdParty], pathname), {
      links: [cdnPage, mirror, extra],
      active: true,
    });
  assert.deepEqual(visible([cdn], "/admin"), {
    links: [cdnPage, mirror],
    active: false,
  });
  assert.deepEqual(visible([cdn], cdnPage, limited("settings:media-mirror")), {
    links: [mirror],
    active: false,
  });
  assert.deepEqual(visible([cdn], cdnPage, limited("settings:cdn")), {
    links: [cdnPage],
    active: true,
  });
  assert.deepEqual(visible([cdn], mirror, limited("settings:read")), {
    links: [],
    active: false,
  });
  assert.deepEqual(visible([], mirror, limited("settings:cdn")), {
    links: [],
    active: false,
  });
  assert.equal(adminRoutePermission(mirror), "settings:media-mirror");
  assert.equal(adminRoutePermission(mirror + "/"), "settings:media-mirror");
});

test("page contributions require the admin surface, local renderer and permissions", () => {
  const add = ({
    adminPages,
    components,
  }: Parameters<FrontendPlugin["setup"]>[0]) => {
    components.register(definition.component);
    adminPages.register(definition);
  };
  const publicPlugin: FrontendPlugin = { ...fixture(add), surface: undefined };
  assert.throws(() => createPluginRegistry([publicPlugin]), /admin navigation/);
  assert.throws(
    () =>
      createPluginRegistry([
        fixture(({ adminPages }) => adminPages.register(definition)),
      ]),
    /renderer must be registered/,
  );
  assert.throws(
    () =>
      createPluginRegistry([
        fixture(({ adminPages, components }) => {
          components.register(definition.component);
          adminPages.register({ ...definition, menu: { group: "unknown" } });
        }),
      ]),
    /Unknown admin page group/,
  );
  const [page] = createPluginRegistry([fixture(add)]).adminPages;
  const user: AuthUser = {
    id: "member",
    username: "member",
    display_name: "Member",
    role: "user",
    permissions: { "settings:read": "all" },
  };
  assert.ok(!can(user, page.permission, null));
  assert.ok(
    can(
      { ...user, permissions: { [page.permission]: "all" } },
      page.permission,
      null,
    ),
  );
});

import { builtinAdminModule } from "./builtin-module";
import type { GeneralMenu } from "../contracts/settings";
import { adminPageIcon, createAdminRegistry } from "./registry";
import { contentAdminModule } from "@/core/content-management/registry";
import type {
  RegisteredPluginAdminMenuGroup,
  RegisteredPluginAdminPage,
} from "@/core/plugins/admin-page-types";
import { pluginAdminHref } from "@/core/plugins/admin-routes";

/** Explicit trusted imports only. The immutable host catalog is distinct from node-scoped settings templates. */
const modules = [builtinAdminModule, contentAdminModule];
export const adminRegistry = createAdminRegistry(modules);
export const adminNavigationGroups = adminRegistry.navigation;
export const adminNavigation = Object.freeze(
  adminNavigationGroups.flatMap((group) => group.items),
);
export const adminDestination = adminRegistry.resolve;
const hostBranches = adminNavigationGroups.flatMap((group) => group.branches);
export const hostMenuBranch = (id?: string) =>
  hostBranches.find((branch) => branch.id === id);

export function deliveryMenuVisible(href: string) {
  return href !== "/admin/plugins/core.media-mirror/settings";
}

function ownedGroupId(pluginId: string, group: string) {
  return `plugins.${pluginId}.group.${group}`;
}

function coreMenuGroup(id?: string) {
  return id && adminNavigationGroups.some((group) => group.id === id)
    ? id
    : "core.settings";
}

export function createAdminPluginRegistry(
  pages: readonly RegisteredPluginAdminPage[],
  groups: readonly RegisteredPluginAdminMenuGroup[],
  templates: readonly GeneralMenu[] = [],
) {
  if (!pages.length && !templates.length) return adminRegistry;
  return createAdminRegistry([
    ...modules,
    {
      id: "backend",
      pages: templates
        .filter((menu) =>
          /^backend\.[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/.test(menu.meta.page_id),
        )
        .map((menu) => ({
          id: menu.meta.page_id,
          href: `/admin/settings/general/${menu.meta.page_id}`,
          label: menu.label,
          type: "general-settings",
          meta: { ...menu.meta, schema_version: menu.meta.schema_version ?? 1 },
          icon: adminPageIcon(menu.icon),
          description: "",
          menu: { group: "core.settings", order: 85 },
        })),
    },
    {
      id: "plugins",
      groups: groups
        .filter((group) => !group.parent)
        .map((group) => ({
          id: ownedGroupId(group.pluginId, group.id),
          label: group.label,
          order: group.order ?? 80,
        })),
      branches: groups.flatMap((group) =>
        group.parent
          ? [
              {
                id: ownedGroupId(group.pluginId, group.id),
                label: group.label,
                order: group.order ?? 80,
                group: coreMenuGroup(group.parent),
                icon: group.icon ?? "extension",
              },
            ]
          : [],
      ),
      pages: pages.map((page) => {
        const menu = page.menu || undefined;
        const group = groups.find(
          (item) => item.pluginId === page.pluginId && item.id === menu?.group,
        );
        const groupId = group && ownedGroupId(group.pluginId, group.id);
        const branch = group ? undefined : hostMenuBranch(menu?.group);
        return {
          id: `plugins.${page.pluginId}.page.${page.id}`,
          ...(page.type === "general-settings"
            ? {
                type: page.type,
                meta: {
                  page_id: `plugins.${page.pluginId}.page.${page.id}`,
                  schema_version: 1 as const,
                },
              }
            : {}),
          href: pluginAdminHref(page.pluginId, page.id),
          label: page.label,
          description: page.description ?? "",
          icon: page.icon ?? "extension",
          menu:
            page.menu === false
              ? null
              : {
                  group: group?.parent
                    ? coreMenuGroup(group.parent)
                    : (groupId ?? branch?.group ?? coreMenuGroup(menu?.group)),
                  branch: group?.parent ? groupId : branch?.id,
                  order: page.menu?.order ?? 80,
                },
        };
      }),
    },
  ]);
}

export type { AdminPageRegistration as AdminDestination } from "./registry";

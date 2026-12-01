import { builtinAdminModule } from "../builtin-module";
import { adminRoutePermission } from "../../accounts/permissions";
import type { RegisteredPluginAdminPage } from "../../plugins/admin-page-types";
import type {
  GeneralComponent,
  GeneralMenu,
  GeneralPage,
} from "../../contracts/settings";
import { nativeFields, nativeSections } from "./native";

function template(menu: GeneralMenu): GeneralPage {
  const main = menu.meta.page_id + ".main";
  const entries = Object.entries(nativeSections[menu.meta.page_id] ?? {});
  const sections = [
    { id: main, label: menu.label, order: 0 },
    ...entries.map(([id, label], i) => ({ id, label, order: (i + 1) * 10 })),
  ];
  const components: GeneralComponent[] = entries.map(([section, label]) => ({
    section,
    id: `host.${section}`,
    label,
    kind: "panel",
    control: "host.native",
    order: 0,
  }));
  components.push({
    id: `host.${menu.meta.page_id}.body`,
    section: main,
    label: menu.label,
    kind: "panel",
    control: "host.native",
    order: 0,
  });
  let nextOrder = 10;
  for (const [id, section, label, type, help] of nativeFields) {
    if (entries.some(([key]) => key === section))
      components.push({
        id,
        section,
        label,
        help,
        kind: "field",
        order: nextOrder++,
        control: `form.${type}`,
        value_type: type === "boolean" ? "boolean" : "string",
      });
  }
  return { menu, sections, components };
}

export const builtinSettingsTemplates = builtinAdminModule.pages.flatMap(
  (page) =>
    "meta" in page
      ? [
          template({
            type: page.type,
            meta: page.meta,
            label: page.label,
            icon: page.icon,
            permission: adminRoutePermission(page.href) ?? "workspace:read",
          }),
        ]
      : [],
);

export function pluginTemplates(
  pages: readonly RegisteredPluginAdminPage[],
): GeneralPage[] {
  return pages
    .filter((page) => page.type === "general-settings" && page.menu !== false)
    .map((page) => {
      const result = template({
        type: "general-settings",
        label: page.label,
        icon: page.icon ?? "extension",
        permission: page.permission,
        meta: {
          page_id: `plugins.${page.pluginId}.page.${page.id}`,
          schema_version: 1,
        },
      });
      result.sections!.push(...structuredClone(page.sections ?? []));
      result.components!.push(
        ...structuredClone(page.settingsComponents ?? []),
      );
      return result;
    });
}

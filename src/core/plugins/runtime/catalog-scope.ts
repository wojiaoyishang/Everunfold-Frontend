import type { FrontendPlugin } from "../types";
import { nodePluginFields } from "../node-management";
import type { CdnFrontend, NodePluginPolicy } from "@/core/contracts/settings";
import type { PluginPackage, RuntimeCatalog } from "./types";

export function publicPluginAvailable(catalog: RuntimeCatalog, id: string) {
  return (
    !catalog.disabled.includes(id) && !catalog.sharedDisabled?.includes(id)
  );
}

export function unconfirmedSharedPlugins(
  packages: readonly {
    manifest: Pick<PluginPackage, "id" | "build">;
    registry: {
      pages: readonly unknown[];
      shortcodes: readonly unknown[];
      componentNames: readonly unknown[];
    };
  }[],
  builds: Readonly<Record<string, string>>,
) {
  return packages
    .filter(
      ({ manifest, registry }) =>
        (registry.pages.length ||
          registry.shortcodes.length ||
          registry.componentNames.length) &&
        builds[manifest.id] !== manifest.build,
    )
    .map(({ manifest }) => manifest.id);
}

export function scopePluginCatalog<T extends { manifest: PluginPackage }>(
  installed: { packages: T[]; errors: RuntimeCatalog["errors"] },
  disabled: readonly string[],
  surface?: "admin",
) {
  const packages = installed.packages.filter(
    (item) => item.manifest.surface === surface,
  );
  const ids = new Set(packages.map((item) => item.manifest.id));
  const publicDirectories = new Set(
    installed.packages
      .filter((item) => item.manifest.surface === undefined)
      .map((item) => item.manifest.directory),
  );
  // Unverified packages may be admin-only. Report those build errors in the workspace.
  const errors = installed.errors.filter(({ directory }) =>
    surface === "admin"
      ? !publicDirectories.has(directory)
      : publicDirectories.has(directory),
  );
  return { packages, disabled: disabled.filter((id) => ids.has(id)), errors };
}

/** Keep raw overrides in storage so a temporarily unavailable field can reappear. */
export function effectivePluginOptions(
  packages: readonly { plugin: Pick<FrontendPlugin, "id" | "management"> }[],
  policy: NodePluginPolicy,
  defaults?: CdnFrontend | null,
) {
  const result: NonNullable<NodePluginPolicy["options"]> = {};
  for (const { plugin } of packages) {
    const raw = policy.options?.[plugin.id] ?? {};
    for (const field of nodePluginFields(plugin.management, policy.enabled)) {
      const inherited = field.inherit_from
        ? defaults?.[field.inherit_from.slice(4) as keyof CdnFrontend]
        : undefined;
      const value = Object.hasOwn(raw, field.key) ? raw[field.key] : inherited;
      if (value !== undefined) (result[plugin.id] ??= {})[field.key] = value;
    }
  }
  return result;
}

/** Only explicitly public values owned by enabled packages can leave the worker. */
export function publicPluginOptions(
  packages: readonly { plugin: Pick<FrontendPlugin, "id" | "management"> }[],
  disabled: readonly string[],
  options?: Record<string, Record<string, string | boolean>>,
) {
  const result: Record<string, Record<string, string | boolean>> = {};
  for (const { plugin } of packages) {
    if (disabled.includes(plugin.id) || !options?.[plugin.id]) continue;
    const values = options[plugin.id];
    for (const field of plugin.management?.fields ?? []) {
      if (field.public && Object.hasOwn(values, field.key))
        (result[plugin.id] ??= {})[field.key] = values[field.key];
    }
  }
  return result;
}

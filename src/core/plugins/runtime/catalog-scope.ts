import type { PluginPackage, RuntimeCatalog } from "./types";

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

/** Only explicitly public values owned by enabled packages can leave the worker. */
export function publicPluginOptions(
  packages: readonly { manifest: Pick<PluginPackage, "id" | "management"> }[],
  disabled: readonly string[],
  options?: Record<string, Record<string, string | boolean>>,
) {
  const result: Record<string, Record<string, string | boolean>> = {};
  for (const { manifest } of packages) {
    if (disabled.includes(manifest.id) || !options?.[manifest.id]) continue;
    const values = options[manifest.id];
    for (const field of manifest.management?.fields ?? []) {
      if (field.public && Object.hasOwn(values, field.key))
        (result[manifest.id] ??= {})[field.key] = values[field.key];
    }
  }
  return result;
}

import "server-only";
import path from "node:path";
import { cache } from "react";
import {
  readConfiguration,
  readPageConfiguration,
  projectRoot,
} from "@/core/config/server";
import { activeNodePolicy } from "./worker-state";
import { readAppliedSettings } from "@/server/settings/current";
import { installRuntimePlugins } from "@/core/plugins/runtime/store";
import {
  activateInstalledPlugins,
  pluginAssetCache,
  readPluginManifests,
  publicPackage,
  sha256,
} from "./packages";
import { themeRegistry } from "@/core/extensions/themes";
import type { RuntimeCatalog } from "@/core/plugins/runtime/types";
import {
  scopePluginCatalog,
  publicPluginOptions,
  unconfirmedSharedPlugins,
} from "@/core/plugins/runtime/catalog-scope";
import { pluginEnabled } from "@/core/settings/plugin-activation";

export const readRuntimeCatalog = cache(
  async (surface?: "admin"): Promise<RuntimeCatalog> => {
    const root = projectRoot(),
      config = readPageConfiguration();
    const [installed, applied] = await Promise.all([
      readPluginManifests(
        config.plugins.directory,
        path.join(root, "var/cache/plugin-packages"),
      ),
      readAppliedSettings(),
    ]);
    const buildErrors = [...installed.errors];
    if (process.env.NODE_ENV !== "production") {
      const { readFile } = await import("node:fs/promises");
      try {
        const raw = await readFile(
          path.join(config.plugins.directory, ".errors.json"),
          "utf8",
        );
        if (raw.length <= 512 * 1024) buildErrors.push(...JSON.parse(raw));
      } catch {
        /* A build has not reported errors. */
      }
    }
    const preferences = applied.publicSettings?.extensions;
    const local = activeNodePolicy(
      config.frontendNodeId,
      config.settings.sourceEpoch,
    );
    const managed = Boolean(
      local || applied.policy?.plugins || config.settings.sourceEpoch,
    );
    const disabled = installed.packages
      .map(({ manifest }) => manifest.id)
      .filter(
        (id) =>
          !applied.publicSettings ||
          (managed
            ? !local?.policy.enabled?.includes(id)
            : !pluginEnabled(preferences, id)),
      );
    const theme = preferences?.theme || config.theme.active;
    themeRegistry.chain(theme);
    const {
      packages: installedForSurface,
      disabled: disabledForSurface,
      errors: scopeErrors,
    } = scopePluginCatalog(
      { ...installed, errors: buildErrors },
      disabled,
      surface,
    );
    const { packages: active, errors } = await activateInstalledPlugins(
      { packages: installedForSurface, errors: scopeErrors },
      (manifest) => !disabledForSurface.includes(manifest.id),
    );
    const sharedBuilds =
      !surface && managed
        ? (applied.publicSettings?.shared_frontend_plugins ?? {})
        : undefined;
    const sharedDisabled = sharedBuilds
      ? unconfirmedSharedPlugins(active, sharedBuilds)
      : [];
    const activeById = new Map(active.map((item) => [item.manifest.id, item]));
    const plugins = installedForSurface.flatMap(({ manifest }) => {
      const item = activeById.get(manifest.id);
      if (item) return [publicPackage(item.manifest, item.registry)];
      return disabledForSurface.includes(manifest.id)
        ? [publicPackage(manifest)]
        : [];
    });
    const options = publicPluginOptions(
      active,
      disabledForSurface,
      local?.policy.options,
    );
    const assetOrigins = {
      frontend: config.publicSiteUrl,
      backend: new URL(config.backendBaseUrl).origin,
    };
    const revision = sha256(
      JSON.stringify({
        options,
        assetOrigins,
        builds: plugins.map((item) => item.build),
        disabled: disabledForSurface,
        sharedDisabled,
        sharedBuilds,
        theme,
        errors,
      }),
    );
    if (!surface)
      installRuntimePlugins(
        active.map((item) => item.plugin),
        [...disabledForSurface, ...sharedDisabled],
        revision,
        assetOrigins,
      );
    return {
      protocol: "plugin-catalog-2",
      assetOrigins,
      options,
      revision,
      theme,
      disabled: disabledForSurface,
      sharedDisabled,
      sharedBuilds,
      plugins,
      errors,
      development: process.env.NODE_ENV !== "production",
    };
  },
);

export async function readPluginAsset(
  directory: string,
  filename: string,
  surface?: "admin",
) {
  const config = readConfiguration();
  const installed = await readPluginManifests(
    config.plugins.directory,
    path.join(projectRoot(), "var/cache/plugin-packages"),
  );
  const accepted = installed.packages.find(
    (item) =>
      item.manifest.directory === directory &&
      item.manifest.surface === surface,
  );
  if (!accepted) return null;
  const asset = await accepted.asset(filename).catch(() => undefined);
  if (asset) return asset;
  // Old content-addressed resources remain usable by already-open editor sessions.
  const { readFile, lstat } = await import("node:fs/promises");
  const file = pluginAssetCache(
    path.join(projectRoot(), "var/cache/plugin-packages"),
    accepted.manifest,
    filename,
  );
  const info = await lstat(file).catch(() => null);
  if (
    !info?.isFile() ||
    info.size > 16 * 1024 * 1024 ||
    !/^[a-z]+\.[0-9a-f]{64}\.(?:mjs|css|png|webp|svg|woff2?|ttf|otf|jpg|jpeg|gif|webm|mp4)$/.test(
      filename,
    )
  )
    return null;
  const bytes = await readFile(file);
  if (!filename.includes(sha256(bytes))) return null;
  return bytes;
}

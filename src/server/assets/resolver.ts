import path from "node:path";
import {
  createResourceResolver,
  originResourceUrl,
  type ResolveResource,
} from "@/core/assets/urls";
import type { FrontendConfiguration } from "@/core/config/schema";
import type { PublicSettings } from "@/core/contracts/settings";
import { pluginEnabled } from "@/core/settings/plugin-activation";
import {
  activateInstalledPlugins,
  readPluginManifests,
} from "../plugins/packages";
import { activeNodePolicy } from "../plugins/worker-state";

export async function resourceResolverForNode(
  root: string,
  config: FrontendConfiguration,
  settings: PublicSettings | null,
  managed: boolean,
): Promise<ResolveResource> {
  if (!settings?.cdn) return originResourceUrl;
  const local = activeNodePolicy(
    config.frontendNodeId,
    config.settings.sourceEpoch,
  );
  if (!local && (managed || config.settings.sourceEpoch))
    return originResourceUrl;
  const installed = await readPluginManifests(
    path.resolve(root, config.plugins.directory),
    path.join(root, "var/cache/plugin-packages"),
  );
  return createResourceResolver(
    { cdn: settings.cdn },
    (
      await activateInstalledPlugins(installed, (manifest) =>
        local
          ? !!local.policy.enabled?.includes(manifest.id)
          : pluginEnabled(settings.extensions, manifest.id),
      )
    ).packages.flatMap((item) => item.registry.resourceUrlHooks),
  );
}

import "server-only";
import { cache } from "react";
import { originResourceUrl } from "@/core/assets/urls";
import { projectRoot, readPageConfiguration } from "@/core/config/server";
import { readAppliedSettings } from "../settings/current";
import { originAssetsRequested } from "./request";
import { resourceResolverForNode } from "./resolver";

export const readPublicResourceResolver = cache(async () => {
  if (originAssetsRequested()) return originResourceUrl;
  const { publicSettings, policy } = await readAppliedSettings();
  return resourceResolverForNode(
    projectRoot(),
    readPageConfiguration(),
    publicSettings,
    Boolean(policy?.plugins),
  ).catch(() => originResourceUrl);
});

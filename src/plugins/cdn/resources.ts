import type { ResourceUrlHook } from "@everunfold/plugin-sdk";

export const resolveCdnResource: ResourceUrlHook = (asset, { cdn }) => {
  if (asset.kind === "media") {
    const prefix = cdn?.media?.[asset.group];
    return prefix ? `${prefix}/${asset.key}` : undefined;
  }
  if (asset.kind === "theme") {
    const prefix = cdn?.theme;
    return prefix ? prefix + asset.path.slice("/themes".length) : undefined;
  }
  const prefix = cdn?.[asset.group];
  return prefix ? prefix + "/_cdn/origin" + asset.path : undefined;
};

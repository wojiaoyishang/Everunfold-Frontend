import type { PublicPluginPackage } from "./types";
/** Full and embedded editors share these routes; preview and settings pages can update live. */
export function isPluginEditingRoute(path: string) {
  return /^\/admin\/(?:content\/[^/]+\/(?:new|[^/]+\/(?:edit|live))|pages\/(?:new|(?:templates\/)?[^/]+(?:\/live)?))\/?$/.test(
    path,
  );
}
export function packageSetChanged(
  current: ReadonlyMap<string, string>,
  next: readonly Pick<PublicPluginPackage, "id" | "build">[],
) {
  return (
    next.length !== current.size ||
    next.some((plugin) => current.get(plugin.id) !== plugin.build)
  );
}

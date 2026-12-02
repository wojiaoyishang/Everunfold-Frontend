export type PluginSide = "frontend" | "backend";
export type PluginAssetOwner = { id: string; side: PluginSide };
export type PluginAssetOrigins = Partial<Record<PluginSide, string>>;

export const pluginAssetPrefix = "/plugin-assets/";
export const validPluginAssetSegment = (part: string) =>
  /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/.test(part);
export function validPluginAssetPath(parts: readonly string[]) {
  return (
    parts.length > 0 &&
    parts.join("/").length <= 1024 &&
    parts.every(validPluginAssetSegment)
  );
}

export function parsePluginAsset(ref: string, owner: PluginAssetOwner) {
  let { id, side } = owner;
  let parts: string[];
  if (ref.startsWith("@assets/")) {
    parts = ref.slice("@assets/".length).split("/");
  } else if (ref.startsWith("@plugin-assets/")) {
    const [scope, ...rest] = ref.slice("@plugin-assets/".length).split("/");
    if (scope === "frontend" || scope === "backend") {
      side = scope;
      [id, ...parts] = rest;
    } else {
      id = scope;
      parts = rest;
    }
  } else return null;
  if (
    !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(id ?? "") ||
    !validPluginAssetPath(parts)
  )
    return null;
  return { id, side, parts };
}

export function assetUrl(
  ref: string,
  owner: PluginAssetOwner,
  origins: PluginAssetOrigins = {},
): string | null {
  const target = parsePluginAsset(ref, owner);
  if (!target) return null;
  const value = origins[target.side];
  const origin = value ? URL.parse(value) : null;
  if (
    value &&
    (!origin ||
      !["http:", "https:"].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash)
  )
    return null;
  if (!origin && target.side !== owner.side) return null;
  return (
    (origin?.origin ?? "") +
    pluginAssetPrefix +
    target.id +
    "/" +
    target.parts.join("/")
  );
}

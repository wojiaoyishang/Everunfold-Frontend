import { isAdminEntryPath } from "../admin/pathname";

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
  frontendURL?: (value: string) => string | null,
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
  const url =
    (origin?.origin ?? "") +
    pluginAssetPrefix +
    target.id +
    "/" +
    target.parts.join("/");
  return target.side === "frontend" && frontendURL ? frontendURL(url) : url;
}

/** Scope same-origin files to the document's node when displaying them in admin. */
export function frontendAssetForDisplay(value: string) {
  if (typeof window === "undefined") return value;
  const url = URL.parse(value, window.location.href);
  if (
    url?.origin !== window.location.origin ||
    !url.pathname.startsWith(pluginAssetPrefix)
  )
    return value;
  const frame = window as Window & { __ewAsset?: (value: string) => string };
  if (frame.__ewAsset) return frame.__ewAsset(url.href);
  if (!isAdminEntryPath(window.location.pathname)) return value;
  url.pathname =
    "/__plugins/admin/files/" + url.pathname.slice(pluginAssetPrefix.length);
  return url.href;
}

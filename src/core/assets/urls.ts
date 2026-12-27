import type { CdnMedia, PublicSettings } from "@/core/contracts/settings";

type PublishedRules = NonNullable<PublicSettings["cdn"]>;
type MediaGroup = keyof CdnMedia;
type StaticGroup = "javascript" | "css" | "fonts" | "images";
export type PublicAsset =
  | { kind: "media"; key: string; group: MediaGroup }
  | { kind: "theme"; path: string }
  | { kind: "static"; path: string; group: StaticGroup };
export type ResourceHint =
  { kind: "media"; group?: MediaGroup; mediaId?: string } | { kind: "theme" };
export type ResolveResource = (url: string, hint?: ResourceHint) => string;
export type ResourceUrlHook = (
  asset: Readonly<PublicAsset>,
  settings: Readonly<Pick<PublicSettings, "cdn">>,
) => string | undefined;

const staticRoots = [
  "/_next/static/",
  "/__plugins/assets/",
  "/content-features/",
  "/reference/",
];
const image = /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i;
const font = /\.(?:woff2?|ttf|otf)$/i;
const mediaKey =
  /^\d{4}\/(?:0[1-9]|1[0-2])\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/original\.([a-z0-9]{1,12})$/;

function isAssetPath(path: string) {
  return (
    /^\/(?:[a-z0-9_@.~-]+\/)*[a-z0-9_@.~-]+$/i.test(path) &&
    !path.split("/").some((part) => part === "." || part === "..")
  );
}

export function extractStaticResource(
  path: string,
): Exclude<PublicAsset, { kind: "media" }> | undefined {
  if (!isAssetPath(path)) return;
  if (
    /^\/themes\/[a-z][a-z0-9-]*\/[^/]/.test(path) &&
    (image.test(path) ||
      font.test(path) ||
      /\.(?:mp4|webm|ogg|mp3|wav)$/i.test(path))
  )
    return { kind: "theme", path };
  if (!staticRoots.some((root) => path.startsWith(root))) return;
  const group = /\.m?js$/i.test(path)
    ? "javascript"
    : /\.css$/i.test(path)
      ? "css"
      : font.test(path)
        ? "fonts"
        : image.test(path)
          ? "images"
          : undefined;
  if (group) return { kind: "static", path, group };
}

function absoluteAssetUrl(value: string, httpsOnly = false) {
  const match = /^(https?):\/\/([a-z0-9.\-:[\]]+)(\/[^?#]*)?$/i.exec(value);
  if (!match || (httpsOnly && match[1] !== "https")) return;
  const path = match[3] ?? "";
  if (path && !isAssetPath(path)) return;
  const url = URL.parse(value);
  if (url) return url.origin + path;
}

function mediaRoot(value: PublishedRules["media_base_url"]) {
  if (!value) return;
  const cleaned = value.replace(/\/$/, "");
  if (isAssetPath(cleaned)) return cleaned;
  return absoluteAssetUrl(cleaned);
}

export function extractMedia(url: string, root: string, hint?: ResourceHint) {
  // Use the exact published base and upload key, not any matching external filename.
  if (hint?.kind === "theme" || !url.startsWith(root + "/")) return;
  const key = url.slice(root.length + 1);
  const match = mediaKey.exec(key);
  if (!match || (hint?.mediaId && hint.mediaId.toLowerCase() !== match[1]))
    return;
  const extension = match[2];
  let group: MediaGroup = "attachments";
  if (/^(?:jpe?g|png|svg|webp)$/.test(extension)) group = "images";
  else if (/^(?:mp4|webm)$/.test(extension)) group = "videos";
  else if (/^(?:aac|flac|m4a|mp3|oga|ogg|opus|wav)$/.test(extension))
    group = "audio";
  else if (hint?.group === "fonts" && font.test("." + extension))
    group = "fonts";
  else if (font.test("." + extension))
    // A download can have a font suffix without validated font metadata.
    return;
  if (hint?.group && hint.group !== group) return;
  return { kind: "media", key, group } as const;
}

export const originResourceUrl: ResolveResource = (url) => url;

/** Extract a public resource once, then use the first valid transformation. */
export function createResourceResolver(
  settings: Readonly<Pick<PublicSettings, "cdn">>,
  hooks: readonly ResourceUrlHook[],
): ResolveResource {
  if (!hooks.length) return originResourceUrl;
  const root = mediaRoot(settings.cdn?.media_base_url);
  return (url, hint) => {
    const source = url.startsWith("/") ? url : absoluteAssetUrl(url);
    if (!source) return url;
    const asset =
      (root && extractMedia(source, root, hint)) ||
      (hint?.kind !== "media" ? extractStaticResource(source) : undefined);
    if (!asset || (hint?.kind === "theme" && asset.kind !== "theme"))
      return url;
    for (const rewrite of hooks) {
      try {
        const target = rewrite(asset, settings);
        if (typeof target === "string" && absoluteAssetUrl(target, true))
          return target;
      } catch {
        // An optional delivery rule must not take down origin resources.
      }
    }
    return url;
  };
}

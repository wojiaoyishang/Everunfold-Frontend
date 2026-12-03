import type { MediaItem } from "@/core/contracts/settings";
import type { MediaURL } from "@/core/contracts/content-admin";
import { resourceUrl } from "@/core/content/urls";

/** Existing uploaded-font identities and references remain unchanged. */
const identity = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function fontFamily(id: string) {
  const key = id.replace(/^media:/, "");
  return identity.test(key) ? "ef-font-" + key : null;
}

/** Reuse the storage key only when it belongs to the selected media identity. */
export function fontMediaPath(id: string, url: string) {
  const path = URL.parse(url, "https://everunfold.invalid")?.pathname;
  const key = path?.match(
    /\/\d{4}\/(?:0[1-9]|1[0-2])\/([0-9a-f-]+)\/original\.(?:woff2?|ttf|otf)$/,
  );
  return key && identity.test(key[1]) && fontFamily(id) === fontFamily(key[1])
    ? "/media" + key[0]
    : undefined;
}

/** Media detail records carry a MIME and a media identity, including older files without font metadata. */
export function attachmentPreviewFont(item: MediaItem) {
  if (item.kind !== "file" || item.deleted) return;
  const url = resourceUrl(item.url);
  const family = fontFamily(item.id);
  if (!url || !family) return;
  const pathname = URL.parse(url, "https://everunfold.invalid")?.pathname ?? "";
  if (
    !/^font\//i.test(item.mime) &&
    !/\.(woff2?|ttf|otf)$/i.test(pathname) &&
    !/\.(woff2?|ttf|otf)$/i.test(item.label)
  )
    return;
  // This face has no declared weight range; keep it separate from the editor's registered face.
  return {
    url,
    css_family: family + "-preview",
    preview_path: fontMediaPath(item.id, url),
  };
}

export function fontOriginUrl(path: string, backend?: string | null) {
  const origin = backend && resourceUrl(backend);
  return origin ? URL.parse("/_cdn/origin" + path, origin)?.href : undefined;
}

/** Declarations do not preload files. Browsers request a face only when visible text uses it. */
export function fontFace(
  id: string,
  resource: MediaURL,
  fallbackUrl?: string,
): string {
  const family = fontFamily(id),
    info = resource.font,
    url = resourceUrl(resource.original);
  if (!family || !info || !url) return "";
  const fallback = resourceUrl(fallbackUrl);
  const sources = (fallback && fallback !== url ? [url, fallback] : [url]).map(
    (source) =>
      `url("${source.replace(/[<>"'\\\r\n]/g, (char) => encodeURIComponent(char))}") format("${info.format}")`,
  );
  const weight =
    info.weight_min === info.weight_max
      ? String(info.weight_min)
      : `${info.weight_min} ${info.weight_max}`;
  return `@font-face{font-family:"${family}";src:${sources.join(",")};font-weight:${weight};font-style:${info.style};font-display:swap;}`;
}
export function referencedFontFaces(
  html: string,
  media: Record<string, MediaURL> = {},
) {
  const ids = new Set(
    [
      ...html.matchAll(
        /data-font=["']site:\/\/media\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})["']/g,
      ),
    ].map((m) => m[1]),
  );
  return [...ids]
    .sort()
    .map((id) => (media[id] ? fontFace(id, media[id]) : ""))
    .join("\n");
}

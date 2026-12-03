import type { ThemePreferences } from "@/core/contracts/settings";
import { resourceUrl } from "@/core/content/urls";
import { fontFace, fontFamily } from "./media";

export type SelectedMediaFont = NonNullable<
  ReturnType<typeof selectedMediaFont>
>;

export function selectedMediaFont(
  theme?: Pick<ThemePreferences, "font_media_id" | "font_url" | "font_info">,
) {
  const id = theme?.font_media_id ?? "";
  const family = fontFamily(id);
  const url = resourceUrl(theme?.font_url);
  const info = theme?.font_info;
  if (!family || !url || !info) return;
  const path = url.startsWith("/") ? url : new URL(url).pathname;
  const key =
    /\/\d{4}\/(?:0[1-9]|1[0-2])\/([a-f0-9-]+)\/original\.(?:woff2?|ttf|otf)$/.exec(
      path,
    );
  return {
    id,
    url,
    info,
    css_family: family,
    preview_path:
      key && id === "media:" + key[1] ? "/media" + key[0] : undefined,
    stack: `"${family}", -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif`,
  };
}

export function selectedFontFace(
  font: SelectedMediaFont,
  backend?: string | null,
) {
  const fallback =
    backend && font.preview_path
      ? URL.parse("/_cdn/origin" + font.preview_path, backend)?.href
      : undefined;
  return fontFace(font.id, { original: font.url, font: font.info }, fallback);
}

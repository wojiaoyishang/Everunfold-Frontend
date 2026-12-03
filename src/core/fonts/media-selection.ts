import type { ThemePreferences } from "@/core/contracts/settings";
import { resourceUrl } from "@/core/content/urls";
import { fontFace, fontFamily, fontMediaPath, fontOriginUrl } from "./media";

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
  return {
    id,
    url,
    info,
    css_family: family,
    preview_path: fontMediaPath(id, url),
    stack: `"${family}", -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif`,
  };
}

export function selectedFontFace(
  font: SelectedMediaFont,
  backend?: string | null,
  cdnBase?: string | null,
) {
  const origin = font.preview_path && fontOriginUrl(font.preview_path, backend);
  const cdn = resourceUrl(cdnBase)?.replace(/\/+$/, "");
  const hasCdn = !!cdn && font.url.startsWith(cdn + "/");
  return fontFace(
    font.id,
    { original: hasCdn ? font.url : origin || font.url, font: font.info },
    hasCdn ? origin || undefined : undefined,
  );
}

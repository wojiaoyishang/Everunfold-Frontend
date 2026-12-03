import type { ThemePreferences } from "@/core/contracts/settings";
import { resourceUrl } from "@/core/content/urls";
import { fontFamily } from "./media";

export type ReadingBodyFont = NonNullable<ReturnType<typeof readingBodyFont>>;

export function readingBodyFont(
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

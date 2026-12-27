import { extractMedia } from "@/core/assets/urls";
import type { Content } from "./types";

export function isPublicArticle(content: Content) {
  return (
    content.kind === "article" &&
    (!content.access || content.access === "public") &&
    !content.password_required &&
    !content.captcha_required
  );
}

/** Only local, published image identities. The original URL remains the fallback. */
export function publicCoverKey(content: Content, roots: ReadonlySet<string>) {
  const src = content.cover_url;
  if (!src || !isPublicArticle(content)) return;
  for (const root of roots) {
    const asset = extractMedia(src, root, { kind: "media", group: "images" });
    if (!asset || !/\.(?:png|jpe?g|webp)$/.test(asset.key)) continue;
    const id = asset.key.split("/")[2];
    if (content.media_urls[id]?.original === src) return asset.key;
  }
}

export const coverWidths = [384, 640, 960, 1280, 1920];

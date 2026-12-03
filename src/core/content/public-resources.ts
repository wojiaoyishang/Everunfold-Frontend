import type { ResolveResource } from "@/core/assets/urls";
import type { GlossaryContract } from "@/core/contracts/glossary";
import type {
  PublicSettings,
  ThemePreferences,
} from "@/core/contracts/settings";
import { mediaReferenceId } from "@/core/media/references";
import type { Content, PublicSnapshot, Site } from "./types";

type MediaHint = Extract<Parameters<ResolveResource>[1], { kind: "media" }>;
type MediaGroup = MediaHint["group"];
type MediaUrl = Content["media_urls"][string];
type MediaFields = {
  media_urls?: Record<string, MediaUrl>;
  share_image_url?: string | null;
};

function media(
  resolve: ResolveResource,
  url: string,
  group?: MediaGroup,
  reference?: string,
) {
  return resolve(url, {
    kind: "media",
    group,
    mediaId: reference ? mediaReferenceId(reference) : undefined,
  });
}

function resolvedRecord<T>(
  record: Record<string, T>,
  project: (value: T, key: string) => T,
): Record<string, T> {
  let changed = false;
  const entries = Object.entries(record).map(([key, value]) => {
    const next = project(value, key);
    changed ||= next !== value;
    return [key, next] as const;
  });
  return changed ? Object.fromEntries(entries) : record;
}

function projectMediaUrl(
  value: MediaUrl,
  resolve: ResolveResource,
  reference?: string,
  group?: MediaGroup,
): MediaUrl {
  const original = media(
    resolve,
    value.original,
    group ?? (value.font ? "fonts" : undefined),
    reference,
  );
  const webp = value.webp && media(resolve, value.webp, "images", reference);
  return original === value.original && webp === value.webp
    ? value
    : { ...value, original, ...(webp !== undefined ? { webp } : {}) };
}

function projectMediaFields<T extends MediaFields>(
  value: T,
  resolve: ResolveResource,
): T {
  const { media_urls, share_image_url } = value;
  const image = share_image_url && media(resolve, share_image_url, "images");
  const references =
    media_urls &&
    resolvedRecord(media_urls, (entry, id) =>
      projectMediaUrl(entry, resolve, id),
    );
  return image === share_image_url && references === media_urls
    ? value
    : {
        ...value,
        ...(image !== undefined ? { share_image_url: image } : {}),
        ...(references ? { media_urls: references } : {}),
      };
}

function projectContent(content: Content, resolve: ResolveResource): Content {
  const projected = projectMediaFields(content, resolve);
  // Publication resolves the selected media ID into the feature image URL.
  const cover_url =
    content.cover_url && media(resolve, content.cover_url, "images");
  return cover_url === content.cover_url
    ? projected
    : { ...projected, cover_url };
}

type Page = NonNullable<PublicSnapshot["pages"]>[number];

function projectPage(page: Page, resolve: ResolveResource): Page {
  const projected = projectMediaFields(page, resolve);
  const { options } = page;
  const cover = options?.cover_url;
  // Registered pages can store either a media picker result or a literal URL.
  if (typeof cover !== "string" || !cover) return projected;
  const coverUrl = media(resolve, cover, "images");
  return coverUrl === cover
    ? projected
    : { ...projected, options: { ...options, cover_url: coverUrl } };
}

function projectMediaPicks<T extends object>(
  value: T,
  fields: readonly [url: keyof T, id: keyof T, group: MediaGroup][],
  resolve: ResolveResource,
): T {
  let next = value;
  for (const [field, id, group] of fields) {
    const url = value[field];
    const reference = value[id];
    if (
      typeof url !== "string" ||
      !url ||
      typeof reference !== "string" ||
      !reference
    )
      continue;
    const resolved = media(resolve, url, group, reference);
    if (resolved !== url) {
      if (next === value) next = { ...value };
      Object.assign(next, { [field]: resolved });
    }
  }
  return next;
}

function projectTheme(
  value: ThemePreferences,
  resolve: ResolveResource,
): ThemePreferences {
  const profile = projectMediaPicks(
    value,
    [
      ["author_avatar_url", "author_avatar_media_id", "images"],
      ["background_url", "background_media_id", "images"],
      ["background_video_url", "background_video_media_id", "videos"],
      ["font_url", "font_media_id", "fonts"],
      ["header_logo_url", "header_logo_media_id", "images"],
    ],
    resolve,
  );
  const code =
    value.code &&
    projectMediaPicks(
      value.code,
      [["font_url", "font_media_id", "fonts"]],
      resolve,
    );
  const excerptFont = value.feed?.excerpt_font;
  const excerpt =
    excerptFont &&
    projectMediaPicks(
      excerptFont,
      [["font_url", "font_media_id", "fonts"]],
      resolve,
    );
  return excerpt !== excerptFont
    ? { ...profile, code, feed: { ...profile.feed, excerpt_font: excerpt } }
    : code === value.code
      ? profile
      : { ...profile, code };
}

function projectSettings(
  value: PublicSettings,
  resolve: ResolveResource,
): PublicSettings {
  const { site, theme, theme_options, icon_urls, shortcodes } = value;
  const selectedSite = projectMediaPicks(
    site,
    [
      ["avatar_url", "avatar_media_id", "images"],
      ["icon_url", "icon_media_id", "images"],
    ],
    resolve,
  );
  const { discovery } = site;
  return {
    ...value,
    site: {
      ...selectedSite,
      ...(discovery?.share_image
        ? {
            discovery: {
              ...discovery,
              share_image: media(resolve, discovery.share_image, "images"),
            },
          }
        : {}),
    },
    theme: projectTheme(theme, resolve),
    ...(theme_options
      ? {
          theme_options: resolvedRecord(theme_options, (profile) =>
            projectTheme(profile, resolve),
          ),
        }
      : {}),
    ...(icon_urls
      ? {
          icon_urls: resolvedRecord(icon_urls, (url, id) =>
            media(resolve, url, "images", id),
          ),
        }
      : {}),
    ...(shortcodes
      ? {
          shortcodes: shortcodes.map((definition) =>
            definition.media_urls
              ? {
                  ...definition,
                  media_urls: resolvedRecord(definition.media_urls, (url, id) =>
                    media(resolve, url, undefined, id),
                  ),
                }
              : definition,
          ),
        }
      : {}),
  };
}

function projectSite(site: Site, resolve: ResolveResource): Site {
  return {
    ...site,
    avatar_url:
      site.avatar_url &&
      media(
        resolve,
        site.avatar_url,
        "images",
        site.settings?.site.avatar_media_id,
      ),
    hero_url:
      site.hero_url &&
      media(
        resolve,
        site.hero_url,
        "images",
        site.settings?.theme.background_media_id,
      ),
    ...(site.settings
      ? { settings: projectSettings(site.settings, resolve) }
      : {}),
  };
}

/** Project URLs only after validating the replica. Never change its saved values or authored source. */
export function projectPublicResources(
  snapshot: PublicSnapshot,
  resolve: ResolveResource,
): PublicSnapshot {
  const items = snapshot.contents.map((content) =>
    projectContent(content, resolve),
  );
  const changed = items.some(
    (item, index) => item !== snapshot.contents[index],
  );
  if (changed && Object.isFrozen(snapshot.contents)) Object.freeze(items);
  return {
    ...snapshot,
    contents: changed ? items : snapshot.contents,
    site: projectSite(snapshot.site, resolve),
    ...(snapshot.pages
      ? { pages: snapshot.pages.map((page) => projectPage(page, resolve)) }
      : {}),
  };
}

type GlossaryTerm = GlossaryContract["public_detail"]["data"];

export function projectGlossaryTermResources(
  term: GlossaryTerm,
  resolve: ResolveResource,
): GlossaryTerm {
  const projected = projectMediaFields(term, resolve);
  if (!term.feature_image) return projected;
  const feature_image = projectMediaUrl(
    term.feature_image,
    resolve,
    undefined,
    "images",
  );
  return feature_image === term.feature_image
    ? projected
    : { ...projected, feature_image };
}

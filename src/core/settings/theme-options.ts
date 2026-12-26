import type {
  ArticleDisplayPreferences,
  CodePreferences,
  FeedPreferences,
  PublicSettings,
  CachePolicy,
  FooterPreferences,
  NodeSiteOverrides,
  ThemePreferences,
  WheelScrollPreferences,
} from "@/core/contracts/settings";

import { readingTypography } from "./reading-typography";
import { defaultWheelScroll } from "@/core/browser/wheel-scroll-policy";

export const fallbackThemeId = "argon";
export const fontScaleLimits = { min: 75, max: 150, default: 100 } as const;
const articleDefaults: Required<ArticleDisplayPreferences> = {
  show_updated: false,
  show_toc: true,
  show_reader: true,
  meta_order: [
    "author",
    "published",
    "updated",
    "words",
    "reading",
    "comments",
    "views",
  ],
  cover_position: "above",
  words_per_minute: 200,
  han_per_minute: 400,
  stale_days: 0,
  stale_basis: "updated",
  related_basis: "both",
  afterword: "",
  show_author: true,
  show_date: true,
  show_word_count: true,
  show_reading_time: true,
  show_comments: true,
  show_views: true,
  show_share: true,
  show_neighbors: true,
  show_related: true,
  related_count: 6,
  toc_numbered: false,
};
const codeDefaults: Required<CodePreferences> = {
  light_scheme: "paper",
  dark_scheme: "slate",
  line_numbers: true,
  wrap: false,
  collapse_lines: 18,
  font_size: 13,
  line_height: 1.7,
  tab_size: 4,
  font_media_id: "",
  font_url: "",
  font_info: null,
};
const feedDefaults: Required<FeedPreferences> = {
  excerpt_font: null,
  default_type: "all",
  page_size: 10,
  layout: "list",
  density: "comfortable",
  excluded_taxonomy_ids: [],
};
export type RuntimeThemePreferences = Required<
  Omit<ThemePreferences, "navigation">
> & {
  author_tagline: string;
  notice_title: string;
  notice: string;
  footer: FooterPreferences;
  typography: ReturnType<typeof readingTypography>;
  article: Required<ArticleDisplayPreferences>;
  code: Required<CodePreferences>;
  feed: Required<FeedPreferences>;
  wheel_scroll: Required<WheelScrollPreferences>;
  navigation?: ThemePreferences["navigation"];
};
const defaults: RuntimeThemePreferences = {
  author_tagline: "",
  notice_title: "",
  notice: "",
  footer: {},
  typography: readingTypography(),
  author_avatar_media_id: "",
  author_avatar_url: null,
  header_height_desktop: 71,
  header_height_mobile: 56,
  header_brand_mode: "both",
  header_brand_text: "",
  header_logo_media_id: "",
  header_logo_url: "",
  article: articleDefaults,
  code: codeDefaults,
  feed: feedDefaults,
  wheel_scroll: defaultWheelScroll,
  font_scale_percent: fontScaleLimits.default,
  font_media_id: "",
  font_url: "",
  font_info: null,
  accent: "#673bb7",
  mode: "system",
  hero_title: "",
  hero_subtitle: "",
  hero_show_subtitle: true,
  hero_animation: "rise",
  hero_typing_ms: 30,
  sidebar_profile: {},
  sidebar_navigation: {},
  background_media_id: "",
  background_video_media_id: "",
  background_url: "",
  background_video_url: "/themes/argon/background/campfire.webm",
  background_play: true,
  paper_tone: "ivory",
};

export function activeThemeId(
  settings: PublicSettings | null | undefined,
  instanceTheme = fallbackThemeId,
) {
  return settings?.extensions?.theme || instanceTheme;
}

export function themeProfile(
  settings: PublicSettings | null | undefined,
  themeId = activeThemeId(settings),
): RuntimeThemePreferences | undefined {
  if (!settings) return undefined;
  const value =
    settings.theme_options?.[themeId] ??
    (themeId === activeThemeId(settings) ? settings.theme : undefined) ??
    {};
  return {
    ...defaults,
    ...value,
    author_tagline: value.author_tagline ?? settings.site.author_tagline ?? "",
    notice_title: value.notice_title ?? settings.site.notice_title ?? "",
    notice: value.notice ?? settings.site.notice ?? "",
    typography: readingTypography(
      value.typography ?? settings.site.reading?.typography,
    ),
    footer: value.footer ?? settings.site.footer ?? {},
    article: { ...defaults.article, ...value.article },
    code: { ...defaults.code, ...value.code },
    feed: { ...defaults.feed, ...value.feed },
    wheel_scroll: { ...defaultWheelScroll, ...value.wheel_scroll },
  };
}

export function updateThemeProfile(
  settings: PublicSettings,
  themeId: string,
  patch: Partial<ThemePreferences>,
): PublicSettings {
  const current =
    settings.theme_options?.[themeId] ??
    (themeId === activeThemeId(settings) ? settings.theme : undefined);
  const next = { ...current, ...patch };
  return {
    ...settings,
    theme: themeId === activeThemeId(settings) ? next : settings.theme,
    theme_options: { ...settings.theme_options, [themeId]: next },
  };
}

export function nodeThemeOverrides(
  policy: CachePolicy | undefined,
  themeId: string,
): NodeSiteOverrides {
  return policy?.theme_overrides?.[themeId] ?? policy?.site_overrides ?? {};
}

/** Merge into the active theme only; null inherits, while an empty string deliberately hides text. */
export function applyNodeThemeOverrides(
  settings: PublicSettings,
  policy: CachePolicy | null,
  instanceTheme = fallbackThemeId,
) {
  const themeId = activeThemeId(settings, instanceTheme);
  if (!settings.extensions?.theme && themeId !== fallbackThemeId) {
    // The backend cannot know which local theme this node deploys as its default.
    settings = {
      ...settings,
      extensions: { ...settings.extensions, theme: themeId },
      theme: settings.theme_options?.[themeId] ?? {},
    };
  }
  const overrides = nodeThemeOverrides(policy ?? undefined, themeId);
  const patch: Partial<ThemePreferences> = {};
  for (const key of ["author_tagline", "notice_title", "notice"] as const) {
    if (overrides[key] != null) patch[key] = overrides[key];
  }
  return Object.keys(patch).length
    ? updateThemeProfile(settings, themeId, patch)
    : settings;
}

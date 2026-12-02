import type {
  PublicSettings,
  PublicShortcode,
} from "@/core/contracts/settings";

import { activeLanguage, normalizeCatalog } from "@/core/i18n/catalog";
import { translate } from "@/core/i18n/messages";

export const defaultShortcodeDepth = 32;
export const maximumShortcodeDepth = 64;

export type ShortcodeConfiguration = {
  definitions: readonly PublicShortcode[];
  maxDepth?: number;
  missingTemplateLabel?: string;
};

export type RenderShortcodes =
  ShortcodeConfiguration | readonly PublicShortcode[];

export function shortcodeConfiguration(
  source: RenderShortcodes = [],
): ShortcodeConfiguration {
  return "definitions" in source ? source : { definitions: source };
}

export function siteShortcodes(
  settings?: PublicSettings | null,
  locale?: string,
) {
  const catalog = normalizeCatalog(settings?.site.language_catalog);
  const language = activeLanguage(catalog, locale ?? catalog.default_code);
  return {
    definitions: settings?.shortcodes ?? [],
    maxDepth: settings?.site.writing?.shortcode_max_depth,
    missingTemplateLabel: translate(
      "此内容暂无离线副本。",
      language.ui_locale,
      undefined,
      settings?.translations,
      "public",
      language.code,
    ),
  };
}

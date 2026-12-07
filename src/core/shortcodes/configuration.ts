import type {
  PublicSettings,
  PublicShortcode,
} from "@/core/contracts/settings";

import { activeLanguage, normalizeCatalog } from "@/core/i18n/catalog";
import { translate } from "@/core/i18n/messages";

export const defaultShortcodeDepth = 32;
export const maximumShortcodeDepth = 64;
export const defaultPdfLabels = {
  open: "打开 PDF 原件",
  missing: "PDF 附件暂不可用",
  loading: "正在加载 PDF…",
};

export type ShortcodeConfiguration = {
  definitions: readonly PublicShortcode[];
  maxDepth?: number;
  missingTemplateLabel?: string;
  pdfLabels?: typeof defaultPdfLabels;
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
  const text = (label: string) =>
    translate(
      label,
      language.ui_locale,
      undefined,
      settings?.translations,
      "public",
      language.code,
    );
  return {
    definitions: settings?.shortcodes ?? [],
    maxDepth: settings?.site.writing?.shortcode_max_depth,
    missingTemplateLabel: text("此内容暂无离线副本。"),
    pdfLabels: {
      open: text(defaultPdfLabels.open),
      missing: text(defaultPdfLabels.missing),
      loading: text(defaultPdfLabels.loading),
    },
  };
}

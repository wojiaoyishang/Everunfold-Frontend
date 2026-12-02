import type { Content, Site } from "@/core/content/types";
import { pluginEnabled } from "@/core/settings/plugin-activation";
import type { GlossaryRuntimeOptions } from "./runtime";

export function glossaryEnabled(settings: Site["settings"]) {
  return Boolean(
    settings && pluginEnabled(settings.extensions, "everunfold.glossary"),
  );
}

export function contentGlossaryOptions(
  site: Site,
  content: Pick<Content, "show_glossary_tooltips" | "show_glossary_footnotes">,
): GlossaryRuntimeOptions | undefined {
  if (!glossaryEnabled(site.settings)) return undefined;
  const glossary = site.settings?.site.glossary;
  return {
    auto_match: glossary?.auto_match ?? true,
    max_matches_per_page: glossary?.max_matches_per_page ?? 20,
    popup_source: glossary?.popup_source ?? "content",
    show_tooltips: content.show_glossary_tooltips ?? true,
    show_footnotes: content.show_glossary_footnotes ?? true,
  };
}

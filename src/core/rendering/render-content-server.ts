import { siteShortcodes } from "@/core/shortcodes/configuration";
import "server-only";
import { readRuntimeCatalog } from "@/server/plugins/current";
import { renderContent } from "./content";
import { enhanceContentHtml } from "./features/content-features";
import { readAppliedSettings } from "@/server/settings/current";

export async function renderContentForReader(
  content: Parameters<typeof renderContent>[0] & { language?: string },
) {
  await readRuntimeCatalog();
  const settings = await readAppliedSettings();
  const rendered = renderContent(
    content,
    siteShortcodes(settings.publicSettings, content.language),
  );
  return {
    ...rendered,
    html:
      rendered.features.code || rendered.features.math
        ? await enhanceContentHtml(rendered.html)
        : rendered.html,
  };
}
